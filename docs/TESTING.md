# Testing with real clips

    npm run bench                                   # simulated athletes and recorded pose traces
    node tools/bench.mjs clips/front.mov clips/front.csv
    node tools/bench.mjs clips/                     # every clip there that has a .csv beside it

Keep clips and readings in a folder called `clips/`. Git ignores it, and ignores video and CSV files anywhere
else. **This repository is public: never commit clips, names or faces.** In the CSV, athletes are numbers.

## You need

- Node 22.
- Playwright with Chromium: `npm install --no-save playwright && npx playwright install chromium`
- ffmpeg, because that browser cannot play iPhone clips. They are converted first, keeping every frame.

A clip is read frame by frame with the real pose model. Allow several minutes for each on a laptop. With
`--keep` the joints are saved next to the clip, and running that `.trace.json.gz` instead takes seconds.

## Filming

1. iPhone, Slo-mo, 1080p at 120 frames a second. Front view, on its side, 3 to 4 m away, low, propped so it
   cannot move.
2. Three athletes side by side, with their feet and some head room in the picture at all times.
3. Start with everyone standing still for a second. Then 5 jumps each.
4. **All jumps must be in the slow part.** An iPhone plays the start and end of a Slo-mo clip at normal speed.
   In Photos choose Edit, and drag the slow section over the whole clip, before exporting. A clip that changes
   speed halfway cannot be timed. Copying the original file off the phone by cable avoids this altogether.
5. Film some fakes in one clip too: walking through, squats, calf raises. Leave them out of the CSV. Anything
   the app counts there is reported as false.

About 150 jumps without a miss are needed to show 98% detection. Fifteen give an indication.

## Writing down the reference

One row per reading, in any spreadsheet, saved as CSV next to the clip with the same name (`front.mov`,
`front.csv`):

    athlete,jump,method,value,unit,reach,fps,time
    1,1,vertec,298,cm,241,,
    1,1,frames,68,,,120,
    2,1,mat,38.4,cm,,,
    3,1,mat,560,ms,,,

| Column | Meaning |
|---|---|
| `athlete` | 1 to 3, from left to right in the picture when the clip starts |
| `jump` | That athlete's 1st, 2nd, ... jump |
| `method` | `vertec`, `mat`, `frames`, or `known` for a height known another way |
| `value` | Vertec: the height touched. Mat: the jump height, or the air time with unit `ms`. Frames: frames in the air |
| `unit` | `cm` (used when empty), `in` or `ms` |
| `reach` | Vertec only: standing reach, flat-footed, in the same unit |
| `fps` | Frames only: the rate it was *filmed* at, 120 for Slo-mo |
| `time` | Optional: takeoff, in seconds into the clip. Helps to line things up when jumps were missed |

A jump may have several rows, one for each method.

**Vertec.** It measures reach, from standing flat to the highest touch, so it also counts the rise onto the toes
and the stretch of the arm. The bench subtracts the standing reach and then 8 cm for those two. The 8 cm is an
assumption, so the report also prints the gap it found. If that is steady, only the allowance is off
(`VERTEC_ALLOWANCE` in `tools/reference.mjs`), not the app.

**Counting frames.** Step through the clip. Count from the first frame with both feet off the floor up to the
first frame with a foot touching it again. At 120 frames a second one frame is about 1 cm.
A mat or a frame count is a fairer check than a Vertec, as both measure time in the air.

## Reading the report

Each clip is run as a recording, and as if it had been live, at its own rate and at 60 and 30 frames a second.
For each: jumps found, missed and false, and the error in cm (`bias` shows whether the app reads high or low
overall). A low `in range` means the ranges shown in the app are too narrow.

The targets are: at least 98% found, under 1% false, within 3 cm.

## On the phone itself

Speed can only be checked on the phone. In the app, look at the bar at the bottom of Setup: it shows the frame
rate really reached with everybody in view, and the expected error. Worth checking on the oldest phone you use:

- the camera is ready within 3 seconds, from the second start on;
- the rate stays at about 30 or more with three athletes, also after ten minutes;
- a number shows within a second of landing;
- it opens in aeroplane mode from the home screen.
