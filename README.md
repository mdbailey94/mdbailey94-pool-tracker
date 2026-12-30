# Jump Height

Measure the vertical jump of up to three athletes at once with one phone. Prop the phone in front of them,
tap **Start camera**, and each athlete's height appears in huge numbers as they land. It runs in the browser,
installs to the home screen and works offline. There are no accounts, and no video or data leaves the phone.

## Using it

1. **Place the phone.** Low and steady, 3 to 4 m in front of the athletes, on its side, leaning back a little.
   Athletes stand side by side, facing it. The front camera is used, so they can see their own numbers;
   Settings has the back camera and, where the phone has one, the wide lens.
2. **Setup.** Each athlete has a coloured spot, and a label that says what to fix: *Step back*, *Come closer*,
   *Spread out*. It turns green when they are placed well and still. The top of the screen turns red and says
   what to do when the phone's position, the light or the frame rate is too poor to measure. Once everyone is
   green the session starts by itself. **Start** begins it sooner.
3. **Live.** Athletes jump whenever they like, one after another or together. Every counted jump makes a
   sound, and shows its height a quarter of a second or so after landing. The newest number has a frame around
   it, with the athlete's jump before and best beside it. Nobody has to wait for anybody else.
4. **Finish**, then **Finish now**, opens the review: every number on one sheet. Tap an athlete's heading to name
   them; names used before are one tap each. Tap a jump to replay it, move it to another athlete, or delete it.
   Everything can be undone. Jumps marked **?** are doubtful: **Check** goes through them one after another.
5. **History** lists the athletes who have been named, and every session, and can be searched by name or date.
   An athlete's page says whether they are going up or down. **Export** saves a CSV.

For the most reliable numbers: good light, a plain background, feet and head room in the picture, and landing
on the same spot with legs as straight as at takeoff.

**Measure a video** does the same with a recording. Film at 120 frames a second (Slo-mo on an iPhone) for the
most precise result. The frame rate and any slow motion are worked out from the clip.

**On an iPhone,** use Share, Add to Home Screen, and open it once with a connection so it is stored for offline
use. The home screen app and Safari keep separate sessions, so pick one and stay with it.

## How it measures

A pose model (MediaPipe Pose Landmarker, running on the phone) finds each body in every frame. The time T
between the feet leaving and touching the floor gives the height:

    height = g × T² / 8          0.5 s in the air is about 31 cm

- **The phone's lean** is undone first, using the motion sensor and the athletes' own proportions.
- **Bent-knee landings** add air time. The hips are lower at landing than at takeoff, so the difference is
  measured, the height is adjusted down, and the jump is flagged.
- **Between frames:** takeoff and landing are placed more finely than one frame by fitting the path of the feet.
- **Who is who** is kept by position, size and clothing colours. When two athletes cross and cannot be told
  apart again, their next jumps are marked to be checked instead of being guessed.
- **Not counted:** walking, squats, calf raises, stepping in and out, and hops under 10 cm.

Every jump has a likely range and a confidence of high, medium or low. A jump to be checked only counts towards
a best or average once you have settled it, unless there is nothing better.

| Frames a second | Expected error, 40 cm jump |
|---|---|
| 30 | ±4.0 cm |
| 60 | ±3.7 cm |
| 120 | ±3.5 cm |

That is the error 95 jumps in 100 should stay within. The app measures the phone's real frame rate and shows
the figure for it.

**A Vertec or wall test reads higher.** It also counts the rise onto the toes and the stretch of the arm,
usually 5 to 12 cm. Settings has an adjustment to match one.

## How accurate it is

**No phone video of real athletes has been checked against a Vertec, jump mat or force plate yet.** What has been checked is below. [docs/TESTING.md](docs/TESTING.md) explains how to test it with real clips.

- **Simulated athletes:** three at a time, 30, 60 and 120 frames a second, front, diagonal and side-on, with
  overlapping jumps, crossings and fakes. All of 1656 jumps were found, with no false jumps. In the recommended
  setup 99.4% were within 3 cm, and the average error was 0.8 cm. A second set, never used while building the
  app, gave the same.
- **The real pose model** on clips made from photos of people moved along a known jump: 25 of 25 jumps found,
  none false, worst error 2.0 cm. This tests the model and the timing, not how real bodies move.
- **Real jumps on force plates,** recorded in 3D and filmed by simulated cameras from all round. On 66 jumps by children
  and adolescents never used for tuning, made one at a time, 99% were found, none false, and the average error was
  1.3 cm. At 15 frames a second it was the same, and at 10 it still found 95%. [docs/GAUNTLET.md](docs/GAUNTLET.md)
  has the details and compares other methods.

**Heights read about 2 to 3 cm higher than in versions before this timing.** Saved results keep their old numbers, so a
trend that spans the change shows a step that is not the athlete's.

## Developing

    npm start               # http://localhost:8080
    npm test                # everything that runs without a browser, about a minute
    npm run test:browser    # the app itself, in Chromium with simulated athletes (needs Playwright)
    npm run bench           # how well it measures: detected, missed, false, height error

There is nothing to build and there are no dependencies. The camera needs HTTPS or `localhost`. Pushes to
`main` publish to GitHub Pages once the tests pass. [DECISIONS.md](DECISIONS.md) says why things are as they are.

| Files | What they do |
|---|---|
| `src/app.js`, `src/ui/` | The screens; `motion.js` has everything that moves, `art.js` the drawings |
| `src/engine.js` | One frame of bodies in, jumps per athlete out |
| `src/jump.js` | Finds jumps and works out height and range |
| `src/identity.js`, `src/looks.js` | Who is who |
| `src/level.js`, `src/setup.js` | The phone's lean; what to fix before jumping |
| `src/capture.js`, `src/clock.js` | Camera, video files and exact frame times |
| `src/model.js`, `src/pose.js` | The pose model |
| `src/replay.js`, `src/clips.js` | Replays, kept on the phone |
| `src/session.js`, `src/store.js` | Sessions, undo, history, CSV |
| `src/trend.js` | Whether an athlete is improving |
| `sw.js` | Offline copy and updates |
| `tools/` | The test bench |
| `vendor/` | The pose model, its runtime and the fonts |

This repository is public: never commit clips, names or readings of athletes. `.gitignore` and a test guard
against it.
