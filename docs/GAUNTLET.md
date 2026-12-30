# The gauntlet

Which way of tracking a person and reading their jump works best, from any camera angle?

    npm run gauntlet                                    # simulated athletes from all round (minutes)
    node tools/gauntlet/gauntlet.mjs --fps 60           # one frame rate
    node tools/gauntlet/real.mjs traces/ --truth truth.json   # real clips, against flights counted by eye

Every method gets the same bodies. They are in `tools/gauntlet/methods.mjs`.

## Simulated athletes: exact heights

Five body angles (front, 45°, side, 135°, from behind) at four camera heights (floor, table, 1.4 m tripod,
2.6 m overhead), with fakes. 600 jumps, half at 30 and half at 60 frames a second.

| Method | Found | False | Mean error | Within 3 cm |
|---|---|---|---|---|
| **App, timed by the toes (now)** | 100% | 0 | **0.9 cm** | **98.7%** |
| Whole curve, by the toes | 98.7% | 0 | 0.9 cm | 98.0% |
| App, timed by heel or toe (before) | 100% | 0 | 3.3 cm | 74.3% |
| Feet above a line | 99.0% | 13 | 4.9 cm | 37.4% |
| Hip rise, scaled by body size | 99.7% | 2 | 6.3 cm | 17.1% |
| Bend of the hips' arc, scaled by gravity | 99.3% | 0 | 6.5 cm | 32.7% |

Mean error of the live app in cm, by body angle:

| | Front | 45° | Side | 135° | Behind |
|---|---|---|---|---|---|
| Before | 0.8 | 0.9 | 1.0 | 5.8 | 8.0 |
| Now | 0.8 | 0.9 | 0.8 | 0.9 | 1.0 |

**Why:** the app took the lower of heel and toe as the foot. From behind, with the camera above the floor, that is
the heel, which lifts before the toes leave the ground. The clock started early and stopped late.

The simulator was built with the app in mind and its toes are as easy to see from behind as from the front. Real
ones are not, so expect less than this from real clips.

## Real clips: what the simulator does not show

437 clips from nine classes of the public Kinetics-700 set were gathered: skipping, jumping jacks, squats, dunks,
volleyball and others. 335 were sharp and fast enough to use, and 127 of those had a steady camera. Most hold no clear jump of
10 cm or more. Nine stretches were labelled frame by frame: 12 jumps, 6 lower hops and 4 fakes (squats, a lunge). At
25 to 30 frames a second a label is good to about one frame, or 2 to 4 cm. The clips and labels are not in this
repository.

One athlete in view, by pose model: jumps found of 12, false jumps, and low hops read 5 cm or more too high.

| | Lite (the app's) | Full | Heavy |
|---|---|---|---|
| App, live, before | 2, 0, 2 | 1, 0, 1 | 3, 0, 3 |
| App, live, now | 2, 0, 1 | 1, 0, 0 | 3, 0, 0 |
| App with hindsight, then whole curve | 7, 1, 3 | 7, 1, 3 | 8, 0, 1 |
| Feet above a line | 11, 1, 2 | 7, 1, 2 | 10, 1, 0 |

- **Timing by the toes helps here too:** fewer low hops over-read, with every model, and no jump lost.
- **The app misses most jumps made without standing still first.** These people skip or squat-jump again at once. It
  is built for a jump test, where athletes stand first, but letting the whole curve fill the gaps would find more.
  That is not in the app yet: it brought a false jump and more over-read hops.
- **The lite model can lose a body in dim, blurred pictures** and draw it upside down in mid-air.
- **Twelve jumps are too few to choose a pose model.** None of them is a standing jump test, and none has a measured
  height. Clips with a force plate, a mat or 120 frames a second are what is needed next.
