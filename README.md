# WAKECUT

**The person ahead of you in line just became your rival.**

[Fly now](https://tang-vu.github.io/wakecut/) · [Watch the 72-second demo](https://youtu.be/jWcM9FnNdMc) · [Open the booth screen](https://tang-vu.github.io/wakecut/?screen=live) · [JetBrains workflow](AI_SHOWCASE.md) · [Course verification](tooling/EVIDENCE.md)

![WAKECUT title screen](media/Wakecut-01.jpg)

An original one-button air race for the Cloud9 × JetBrains Event Mini Game category. A pilot has 30 seconds to pass 15 gates. Every finished flight leaves an exact replay for the next visitor on that station. The first pilot of the day faces a clearly labeled, unranked pacer.

## Try a two-pilot duel

1. Open **Booth screen** from the title screen. Move that window to the audience display on the same computer and browser profile. Keep it visible and return focus to the pilot window. One display works too.
2. Start a flight. Hold Space, the up arrow, a mouse button or a finger on the sky to climb. Release to dive. The orange jet is yours. Steer the dot in its cockpit through the lime diamonds.
3. A perfect center earns 1,000 points. A partial hit earns 300 to 900 based on distance. Missing never ends the run. The top ten sort by points, perfect gates, gates hit, longest streak and then arrival order.
4. Watch the half-speed replay of the gate with the largest point swing. Hand off with **Next pilot**. The blue jet now follows the prior pilot's exact inputs. The result screen returns home after 16 seconds of inactivity.

Press P or Escape to pause, M for audio, L at home for scores, F for fullscreen where available. An abandoned pause times out after 20 seconds. An unattended flight with no control input leaves no record.

![A pilot races a previous input trace](media/Wakecut-02.jpg)

## Booth setup

There are no build steps, accounts, keys, remote fonts, analytics or paid services. Use a recent Chrome or Edge browser. Download the repository ZIP in advance and extract it. From the directory containing index.html, run

~~~sh
python3 -m http.server 8818 --bind 127.0.0.1
~~~

On Windows with the Python launcher, use `py -m http.server 8818 --bind 127.0.0.1`. Visit [the local game](http://127.0.0.1:8818/). This works from a cold start with Wi-Fi off. The hosted build also caches its game files after a successful first load over HTTPS. Directly opening index.html works for solo play, but local-file storage and cross-tab rules vary by browser. Use localhost for a booth.

Use one active pilot window per station. A second display is a separate browser window on that machine, not a remote device. Each day runs a single course for everyone at the station. Seven courses rotate by local weekday. A session crossing midnight keeps its starting course. Scores are local and the newest seven calendar days are retained. Private browsing or storage failures can make records temporary. Clear site data to erase the cabinet's records.

![Offline spectator window](media/Wakecut-03.jpg)

## Method

The skill is anticipating a change in direction. A fixed 120 Hz integrator moves velocity toward the requested climb or dive speed with a 160 ms response time. Tapping at the target is often too late. At a gate's precise tick, the score depends on vertical distance in normalized playfield coordinates. The perfect band extends 0.035 either side of center and the outer band extends 0.115.

Each recording contains just the ticks at which the button changed state. Physics, collision and scoring run identically for the player and the replay. The last pilot's trace survives refresh. Spectators receive a trace prefix and a clock tick about ten times a second via BroadcastChannel, with storage events as a fallback. They reconstruct the race locally and can join midway. No video or personal data crosses the network.

![Score swing and flight trace comparison](media/Wakecut-04.jpg)

The Java generator and its independent maneuver search are in [tooling](tooling/EVIDENCE.md). IntelliJ IDEA's command-line inspections identified allocations inside the course solver. The changes reduced simulated Plane construction from 70,637 to 119 across seven routes. [Review the evidence](tooling/review/run.txt). The [interactive breakdown](https://tang-vu.github.io/wakecut/demo/proof.html) uses the resulting reference traces.

## Verification

~~~sh
node --test tests/store.test.cjs
cd tooling
java src/WakeCourses.java --check --trace
cd ..
~~~

The game has no runtime dependencies. For browser tests only, install Playwright locally, install its Chromium build and keep the local server above running.

~~~sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/booth.cjs
~~~

CHROMIUM may point to an existing executable. BOOTH_URL may point to another localhost port. The integration test uses two real browser pages and a controlled simulation clock. It covers spectator joins, the input handoff, an exact tie, pause and abandonment, offline reload, twelve finishes, a top-ten limit and the automatic reset. Unit tests include 500 finishes and reloads. No human success rate or event throughput is inferred from simulation.

## Credits and rights

Created by Minh Vu Tang. Code and original project artwork are provided under [MIT](LICENSE) to the extent rights apply. Barlow and Barlow Condensed are bundled under their respective SIL Open Font Licenses in assets/type. The painted title and sky plates were generated for this project with OpenAI image generation. Foreground aircraft, gates and trails are drawn procedurally. The soundtrack and effects are synthesized in sound.js. OpenAI Codex assisted development. The English demo uses synthetic narration and scripted input tracks to demonstrate a reproducible duel. The score examples are actual simulation outcomes from a separate recording profile. The game starts with an empty board.

No GRID data, Riot assets, sponsor artwork or third-party music are bundled. This is an independent competition entry.
