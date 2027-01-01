# WAKECUT course design with IntelliJ IDEA

The browser loads [course.js](../course.js) directly. [WakeCourses.java](src/WakeCourses.java) designs all seven routes from fixed seeds, finds a sequence of presses and releases for each, and checks the resulting flight before writing the game data.

The IntelliJ IDEA Community **2022.3.3** command-line tools inspected and formatted this Java module under Linux. The IDEA build was **IC-223.8836.41** with JetBrains Runtime **17.0.6+1-b653.34**. This use was headless. The IDE and JDK are development tools and the game runs without them.

## What the inspections changed

The same [inspection profile](.idea/inspectionProfiles/Project_Default.xml) reported **10 warnings before and 1 after** on the Java source. The [original report](review/before/) and [final report](review/after/) contain the IDEA XML findings. The [change set](review/changes.patch) includes formatting from the [project style](wake-style.xml). The [command output](review/run.txt) omits local paths, startup messages and an unavailable plugin update check.

- IDEA flagged six allocation sites inside loops. The route search now reuses integer heights until a route qualifies. The solver reuses a trial plane and only saves the best maneuver for each leg.
- The original design method had cyclomatic complexity 16 and an eight-term condition. Sampling and balance checks now have separate functions. The latter checks cadence, distance, range and contrast.
- The inspector also caught a wildcard import and a missing loop initializer. The replay now counts ticks from the start of each leg.
- One allocation warning remains because the solver returns a separate immutable maneuver for each leg. The two remaining spelling notices refer to the names WAKECUT and Sunbreak.

Temporary copies instrumented with constructor counters gave these totals for all seven routes. They measure constructor calls, independent of runtime optimization.

| Type | Before | After |
| --- | ---: | ---: |
| Plane | 70,637 | 119 |
| Leg | 70,630 | 112 |
| Gate | 1,372 | 112 |

## Flight check

Every route has 15 gates between 2.5 and 28.75 seconds, spaced 225 ticks apart at 120 Hz. The search starts at mid-height with zero velocity, carries velocity across gates, and requires at least 30 ticks between changes of input. It also aims for mid-height at the end of the 30-second flight.

The simulated paths passed **105 of 105** gates inside the perfect window of ±0.035 without touching either boundary. The largest center error was 0.015335 of field height. An independent JavaScript replay of the traces produced the same results. These checks demonstrate reachability. They do not estimate human success rates.

The flight traces were byte-identical across the refactor. Changing the first gate from 0.42 to 0.24 in a throwaway copy correctly failed the stale-data check.

## Reproduce

From this directory, use JDK 17 or newer. The first command verifies the committed output and prints toggle ticks starting from released. Apply each toggle before advancing the named zero-based tick. The second command regenerates the data.

```sh
java src/WakeCourses.java --check --trace
java src/WakeCourses.java
```

For the IDE pass, set `IDEA_HOME` to the installation directory. The supplied module uses a local Java SDK named `17`. Use a fresh output directory for each inspection. The following commands use the Linux launchers.

```sh
report=$(mktemp -d)
"$IDEA_HOME/bin/format.sh" -s wake-style.xml src/WakeCourses.java
"$IDEA_HOME/bin/inspect.sh" "$PWD" "$PWD/.idea/inspectionProfiles/Project_Default.xml" "$report" -v2 -d "$PWD/src"
java src/WakeCourses.java --check
```

To inspect the original source, make a separate copy of this directory and run `git apply --reverse review/changes.patch` inside the copy before running the inspector. The original lines correspond to the report before formatting.
