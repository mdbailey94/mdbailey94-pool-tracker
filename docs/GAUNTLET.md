# The gauntlet

Which way of tracking a person and reading their jump works best, from any camera angle?

    npm run gauntlet                                    # simulated athletes from all round (minutes)
    node tools/gauntlet/gauntlet.mjs --fps 60           # one frame rate
    node tools/gauntlet/real.mjs traces/ --truth truth.json   # real clips, against flights counted by eye
    python3 tools/gauntlet/mocap.py organized_subject_data jumps.json.gz      # real jumps on force plates...
    node tools/gauntlet/mocap.mjs jumps.json.gz               # ...filmed by virtual cameras from all round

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

At 120 frames a second the live app finds all 300 jumps, 0.8 cm out on average.

**Do not read 0.9 cm as the app's accuracy on people.** The simulator's feet leave the floor more cleanly than real
ones, as the next test shows.

## Real jumps on force plates, virtual cameras

Children and adolescents jumping on force plates, recorded in 3D: [doi 10.5281/zenodo.21840566](https://zenodo.org/records/21840566)
(CC BY 4.0). The movement and the time in the air are real. The camera and the pose model's noise are simulated.
Of 72 trials, 60 are used; in the other 12 the plates and the feet disagree about how many jumps there were. That
leaves 134 jumps of 13 cm or more, each filmed from the same 20 places at 30 frames a second.

Error against time in the air. A minus sign means it reads low.

| Method | Mean error | On average | Found, one at a time | Found, one after another | False |
|---|---|---|---|---|---|
| **Whole curve** | **2.2 cm** | -2.1 cm | 99% | 96% | 0 |
| App, live, now | 3.0 cm | -2.9 cm | 97% | 85% | 0 |
| App, live, before | 4.1 cm | 0.0 cm | 96% | 87% | 0 |
| Feet above a line | 6.0 cm | -6.0 cm | 82% | 79% | 0 |
| Bend of the hips' arc | 6.4 cm | -6.3 cm | 80% | 75% | 0 |
| Hip rise by body size | 8.9 cm | +8.6 cm | 97% | 78% | 0 |

Errors are for jumps made one at a time. Average signed error of the live app in cm, by body angle:

| | Front | 45° | Side | 135° | Behind |
|---|---|---|---|---|---|
| Before | -3.1 | -3.0 | -2.7 | +2.2 | +7.0 |
| Now | -3.2 | -3.1 | -3.2 | -2.7 | -2.6 |

- **Timing by the toes makes every angle read alike.** Before, the same jump read 10 cm higher from behind than from
  the front.
- **What is left is a steady 3 cm low.** A real foot is still pointing down as it leaves, so the toes start up slowly:
  2 cm in the first 20 ms, where the app's timing expects 4. The simulator makes the same assumption as the app, so
  it could not show this. The plates are not at fault: lined up with the body's movement, the toes leave and touch
  when the plates say.
- **It can be corrected.** Adding one fixed time (19 to 23 ms), learned on half the people, took the live app from
  3.0 to 1.6 cm on the other half.
- **It is not corrected in the app yet**, because the evidence on what the pose model adds disagrees. On clips made from
  photos moved along a known jump it added almost nothing (see the README), which argues for correcting. On the real
  clips below, readings ran 0 to 45 ms long, which argues against, but those were timed by eye to about 35 ms. Video
  of jumps whose time in the air is known would settle it.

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
  height. Phone clips of standing jumps on a mat or force plate, or in 240 frames a second slow motion so the frames in
  the air can be counted, are what is needed next.
