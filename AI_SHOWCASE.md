# Can a pilot actually hit every gate?

The easiest way to lose a booth crowd is to give someone a course that the game itself cannot beat. I wanted seven daily routes, the same challenge for everyone in line, and a way to catch a bad route before the doors open.

## Two implementations, one test

With Codex I separated the flight model from the renderer. The browser records button edges at 120 Hz. A Java course builder searches for a feasible maneuver on each leg. It carries velocity through the gate and keeps at least 30 ticks between changes. Local search is sufficient for these seven verified routes. It does not establish that every possible route is solvable.

I used **IntelliJ IDEA Community 2022.3.3** in headless mode on the Java module. Its inspections called out six loop allocation sites, a design method with complexity 16 and an eight-term condition. Each trial was constructing a fresh plane. The solver was discarding almost all of them.

I used the report to guide the refactor. A reusable scratch plane now resets from the leg's starting state, only the winning maneuver survives, and the course sampler and balance checks are separate. IDEA's command-line formatter applied the project style. I ran the same inspection profile against the revision. The module, profile, before and after reports and patch are all in [tooling](tooling/EVIDENCE.md).

| Check across seven courses | First pass | Revised |
| --- | ---: | ---: |
| IDEA warnings | 10 | 1 |
| Plane constructor calls | 70,637 | 119 |
| Perfect gates in the simulator | 105 | 105 |

The remaining allocation represents the maneuver worth keeping. The counts refer to the offline generator, so they do not imply a frame-rate improvement. The fastest check for a changed race was a comparison of the input traces. The files matched byte for byte, and the JavaScript game engine also scored all 105 centers from the Java traces. The widest error was 0.015335, inside the 0.035 perfect window.

## A failure that mattered at handoff

During the browser test the pilot could open the audience window, switch back and press Space, only to leave the start screen unchanged. Focus had stayed on the link. Another test showed that a held launch press could be lost before the countdown ended. We fixed both and put those interactions into the [two-window test](tests/booth.cjs). The test also disconnects the browser network and reloads both views.

One lesson from working with AI was to ask for artifacts a different implementation could challenge. IDEA supplied a specific finding, the course builder supplied a flight, and the browser supplied an independent score. The same replay mechanism now lets a spectator see exactly where a visitor won their duel.
