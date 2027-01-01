import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.Set;
import java.util.StringJoiner;
import java.util.stream.IntStream;

/**
 * Build the seven WAKECUT routes. All times in the search are exact simulation ticks.
 * Run from the tooling directory with java src/WakeCourses.java [--check] [--trace]
 */
public final class WakeCourses {
    private static final String[] NAMES = {
            "Blue Hour", "High Tide", "Crosswind", "Slipstream", "Red Shift", "Sunbreak", "Last Light"
    };
    private static final int HZ = 120;
    private static final int FIRST = 300;
    private static final int PERIOD = 225;
    private static final int GATES = 15;
    private static final int FINISH = HZ * 30;
    private static final int MIN_HOLD = 30;
    private static final int GRID = 6;
    private static final double RESPONSE = 1.0 - Math.exp(-(1.0 / HZ) / 0.16);
    private static final double PERFECT = 0.035;
    private static final Path OUTPUT = Path.of("../course.js");

    private record Gate(int tick, double y) {
        String json() {
            return "{\"t\":" + tick / (double) HZ + ",\"y\":" + y + "}";
        }
    }

    // Select contours by travel and changes of direction. Each course has an independent seed.
    private static List<Gate> design(int index) {
        Random rng = new Random(0x57414b45L + 7919L * index);
        int[] heights = new int[GATES];
        for (int attempt = 0; attempt < 100_000; attempt++) {
            sample(rng, heights);
            if (balanced(heights)) {
                return IntStream.range(0, GATES)
                        .mapToObj(i -> new Gate(FIRST + PERIOD * i, heights[i] / 100.0))
                        .toList();
            }
        }
        throw new IllegalStateException("No balanced contour for " + NAMES[index]);
    }

    private static void sample(Random rng, int[] heights) {
        int last = 50;
        for (int i = 0; i < heights.length; i++) {
            int maxJump = i == 0 ? 18 : 36;
            int jump;
            do {
                heights[i] = 22 + rng.nextInt(57);
                jump = Math.abs(heights[i] - last);
            } while (jump < 8 || jump > maxJump);
            last = heights[i];
        }
    }

    // Coordinates use integer hundredths to make acceptance independent of rounding.
    private static boolean balanced(int[] heights) {
        int last = 50, oldDelta = 0, turns = 0, distance = 0;
        int low = 100, high = 0, shortest = 100, longest = 0;
        for (int i = 0; i < heights.length; i++) {
            int p = heights[i], delta = p - last;
            if (oldDelta * delta < 0) {
                turns++;
            }
            distance += Math.abs(delta);
            high = Math.max(p, high);
            low = Math.min(p, low);
            if (i != 0) {
                shortest = Math.min(shortest, Math.abs(delta));
                longest = Math.max(longest, Math.abs(delta));
            }
            oldDelta = delta;
            last = p;
        }
        boolean cadence = between(turns, 8, 10);
        boolean travel = between(distance, 285, 308);
        boolean range = low <= 26 && high >= 74;
        boolean contrast = shortest <= 10 && longest >= 32;
        return cadence && travel && range && contrast;
    }

    private static boolean between(int value, int min, int max) {
        return min <= value && value <= max;
    }

    private static class Plane {
        double y = .5;
        double v;
        boolean clipped;

        void advance(boolean down) {
            v += ((down ? -.50 : .50) - v) * RESPONSE;
            y += v / HZ;
            if (y < .08 || y > .92) {
                y = Math.max(.08, Math.min(.92, y));
                v = 0;
                clipped = true;
            }
        }
    }

    private record Leg(boolean firstDown, int flip, int returnAt) {
        boolean downAt(int tick) {
            return input(firstDown, flip, returnAt, tick);
        }
    }

    private static boolean input(boolean firstDown, int flip, int returnAt, int tick) {
        return firstDown ^ (tick >= flip && tick < returnAt);
    }

    // Try a single reversal or two turns, in 50 ms steps from either end.
    // Prefer one turn if the extra turn improves precision by less than 1% of the field.
    // Each end of the leg has at least 250 ms of stable input.
    private static Leg plan(Plane start, int duration, double target) {
        double bestCost = Double.POSITIVE_INFINITY;
        Plane p = new Plane();
        int bestFlip = -1, bestReturn = 0;
        boolean bestDown = false;
        for (boolean down : new boolean[]{false, true}) {
            for (int a = MIN_HOLD; a <= duration - MIN_HOLD; a += GRID) {
                for (int b = duration; b >= a + MIN_HOLD; b -= (b == duration ? MIN_HOLD : GRID)) {
                    p.clipped = false;
                    p.y = start.y;
                    p.v = start.v;
                    for (int i = 0; i < duration; i++) {
                        p.advance(input(down, a, b, i));
                    }
                    double cost = Math.abs(p.y - target) + (b == duration ? 0 : 0.01);
                    if (!p.clipped && cost < bestCost) {
                        bestCost = cost;
                        bestFlip = a;
                        bestReturn = b;
                        bestDown = down;
                    }
                }
            }
        }
        if (bestFlip < 0) {
            throw new IllegalStateException("All paths touch the boundary");
        }
        return new Leg(bestDown, bestFlip, bestReturn);
    }

    private static void verify(String name, List<Gate> gates, boolean trace) {
        Plane plane = new Plane();
        List<Integer> switches = new ArrayList<>();
        boolean down = false;
        int tick = 0, previous = -MIN_HOLD;
        double worst = 0;
        // Reset to mid-height at the finish, after gate 15.
        List<Gate> targets = new ArrayList<>(gates);
        targets.add(new Gate(FINISH, .50));
        for (Gate goal : targets) {
            int duration = goal.tick - tick;
            Leg leg = plan(plane, duration, goal.y);
            for (int step = 0; step < duration; step++) {
                boolean next = leg.downAt(step);
                if (next != down) {
                    if (tick - previous < MIN_HOLD) {
                        throw new AssertionError("Short input");
                    }
                    switches.add(tick);
                    previous = tick;
                    down = next;
                }
                plane.advance(down);
                tick++;
            }
            double error = Math.abs(plane.y - goal.y);
            if (plane.clipped || error > PERFECT) {
                throw new AssertionError(name + " missed at " + tick + " by " + error);
            }
            if (goal.tick < FINISH) {
                worst = Math.max(worst, error);
            }
        }
        System.out.printf(Locale.ROOT, "%-12s  %d perfect   %d changes   max error %.6f%n", name,
                gates.size(), switches.size(), worst);
        if (trace) {
            System.out.println("  Toggle before tick (start released) " + switches);
        }
    }

    private static String encode(String name, List<Gate> gates) {
        StringJoiner row = new StringJoiner(",", "  {\"name\":\"" + name + "\",\"gates\":[",
                "]}");
        for (Gate gate : gates) {
            row.add(gate.json());
        }
        return row.toString();
    }

    public static void main(String[] args) throws IOException {
        List<String> options = Arrays.asList(args);
        if (!Set.of("--check", "--trace").containsAll(options)) {
            throw new IllegalArgumentException("Use --check or --trace");
        }
        StringJoiner days = new StringJoiner(",\n",
                "// Generated by tooling/src/WakeCourses.java\nwindow.WAKE_COURSES = [\n", "\n];\n");
        Set<List<Gate>> routes = new HashSet<>();
        for (int i = 0; i < NAMES.length; i++) {
            List<Gate> gates = design(i);
            if (!routes.add(gates)) {
                throw new AssertionError("Duplicate route");
            }
            verify(NAMES[i], gates, options.contains("--trace"));
            days.add(encode(NAMES[i], gates));
        }
        if (options.contains("--check")) {
            if (!Files.readString(OUTPUT).equals(days.toString())) {
                throw new AssertionError("course.js is stale");
            }
        } else {
            Files.writeString(OUTPUT, days.toString());
        }
    }
}
