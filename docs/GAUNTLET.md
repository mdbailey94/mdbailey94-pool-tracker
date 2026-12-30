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
| **App, live, now** | 100.0% | 0 | 1.0 cm | 98.7% |
| App, live, without the foot curve | 100.0% | 0 | 2.1 cm | 79.5% |
| Whole curve, no allowance for feet | 98.7% | 0 | 1.5 cm | 92.9% |
| App, live, by heel or toe | 99.8% | 0 | 3.1 cm | 72.1% |
| Feet above a line | 99.3% | 13 | 5.4 cm | 6.7% |
| Hip rise, scaled by body size | 99.3% | 2 | 6.3 cm | 16.4% |
| Bend of the hips' arc, scaled by gravity | 98.7% | 0 | 6.5 cm | 10.9% |

**Timed by the toes, not the heel.** The app used to take the lower of heel and toe as the foot. From behind, with
the camera above the floor, that is the heel, which lifts before the toes leave the ground: jumps read 5 to 8 cm high.

The simulated feet follow the path measured on real jumpers (next section). They used to go straight into free flight,
as the app's timing assumed, so the simulator agreed with the app and hid an error on real people.

## Real jumps on force plates, virtual cameras

Children and adolescents jumping on force plates, recorded in 3D: [doi 10.5281/zenodo.21840566](https://zenodo.org/records/21840566)
(CC BY 4.0). The movement and the time in the air are real. The camera and the pose model's noise are simulated.
Of 72 trials, 60 are used; in the other 12 the plates and the feet disagree about how many jumps there were. That
leaves 134 jumps of 13 cm or more, each filmed from the same 20 places.

**What real feet do.** The foot is still pointing down as it leaves, so the toes start up slowly: 2 cm in the first
20 ms where free flight gives 4. They also reach for the floor a little before landing. Timing that ignores this
reads about 3 cm low.

**How the app now finds takeoff and landing** (`src/contact.js`). One curve goes through every frame around the jump:
standing, a gravity arc, standing. Gravity and body size fix how sharply the arc bends, so a few frames are enough, and
the toes' slow start is allowed for in proportion to how far the foot is seen to point.

The foot's path was tuned on people with even numbers. These are the other half: 66 jumps, error against time in the
air, jumps made one at a time. (Two smaller settings, how much of the older timing to mix in and the width of the range,
were chosen looking at everyone.)

| Frames a second | Found, before | Found, now | Mean error, before | Mean error, now |
|---|---|---|---|---|
| 90 | 98% | 100% | 2.6 cm | **1.3 cm** |
| 30 | 98% | 99% | 2.5 cm | **1.3 cm** |
| 15 | 89% | 99% | 2.7 cm | **1.2 cm** |
| 10 | 42% | 95% | 3.0 cm | **1.2 cm** |

No false jumps in any of them. At 30 frames a second, for the same jumps, by method:

| Method | Mean error | On average | Found, one at a time | Found, one after another |
|---|---|---|---|---|
| **App, live, now** | **1.3 cm** | +0.2 cm | 99% | 89% |
| Whole curve, no allowance for feet | 1.9 cm | -1.6 cm | 100% | 95% |
| App, live, without the foot curve | 2.5 cm | -2.4 cm | 98% | 84% |
| App, live, by heel or toe | 3.9 cm | +0.3 cm | 98% | 85% |
| Feet above a line | 6.0 cm | -5.9 cm | 76% | 67% |

- **The angle still matters a little:** 0.8 cm low from the front, 1.6 cm high from behind.
- **The range shown with a height** held the true height in 94% to 100% of these jumps. Before, at 90 frames a second,
  it would have held it in 77%.
- **Low frame rates here are kinder than real ones.** Frames were left out, not blurred. A dim room blurs them too.
- **Not proven with a phone.** On clips made from photos moved along a known jump the pose model adds almost no error,
  so this should carry over. On the two or three jumps the app finds in the real clips below, though, it now reads 10
  to 23 ms longer, about 1 to 1.7 cm further from the times counted by eye, which are good to about 35 ms. Phone video
  of jumps whose time in the air is known would settle it.

## Real clips: what the simulator does not show

437 clips from nine classes of the public Kinetics-700 set were gathered: skipping, jumping jacks, squats, dunks,
volleyball and others. 335 were sharp and fast enough to use, and 127 of those had a steady camera. Most hold no clear jump of
10 cm or more. Nine stretches were labelled frame by frame: 12 jumps, 6 lower hops and 4 fakes (squats, a lunge). At
25 to 30 frames a second a label is good to about one frame, or 2 to 4 cm. The clips and labels are not in this
repository.

One athlete in view, by pose model: jumps found of 12, false jumps, and low hops read 5 cm or more too high. "By the
toes" is before the foot curve above, which finds the same jumps and over-reads one more low hop with the heavy model.

| | Lite (the app's) | Full | Heavy |
|---|---|---|---|
| App, live, by heel or toe | 2, 0, 2 | 1, 0, 1 | 3, 0, 3 |
| App, live, by the toes | 2, 0, 1 | 1, 0, 0 | 3, 0, 0 |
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
