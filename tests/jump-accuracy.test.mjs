import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sweep, fmt } from './support/jumps.mjs';

// Tolerances are what the method measurably achieves on these seeds (with ~15% headroom),
// for jumps of 15–80 cm with MediaPipe-like smoothing (fitted to a real trace), 25% frame-time
// jitter and 3% dropped frames. noise = landmark sd before smoothing, as a fraction of body
// length (0.008 ≈ realistic in motion). The worst cases are short (15–25 cm) jumps, where the
// smoothing lags most around the slow apex. At 15 fps the simulated smoothing lags landings
// more than takeoffs, hence the ~+1 cm bias there.
const ACCURACY = [
  // fps, noise, mean, p90, max (cm), |bias| (cm), misses allowed
  [60, 0.004, 0.6, 1.1, 1.7, 0.5, 0],
  // max was 2.5 before takeoff and landing were kept between the frames that show the
  // feet on and off the ground: that raised one outlier to 2.8 and lowered the mean and p90.
  [60, 0.008, 0.7, 1.6, 2.9, 0.5, 0],
  // p90 was 2.0 before posture adjustments: with landmarks this noisy the hip-drop measure
  // sometimes sees a bent landing that is not there. The mean is unchanged, and real bent
  // landings go from reading 4 cm high to under 1 (see the posture tests below).
  // bias was 0.5 before the timing curve for real feet (contact.js), now 0.53; the mean improved.
  [60, 0.015, 1.15, 2.6, 4.7, 0.6, 2],
  // p90 was 1.5 before the bent-landing correction took off the whole of the extra fall instead
  // of about a third: bent landings improved by centimetres, this by half a millimetre worse.
  [30, 0.004, 0.8, 1.6, 3.3, 0.5, 0],
  [30, 0.008, 1.05, 2.4, 4.5, 0.5, 0],
  [30, 0.015, 1.6, 3.4, 6.3, 0.5, 2],
  [24, 0.008, 1.2, 2.4, 4.4, 0.5, 0],
  [15, 0.008, 1.9, 4.4, 7.5, 1.3, 0],
];
for (const [fps, noise, mean, p90, max, bias, misses] of ACCURACY) {
  test(`accuracy ${fps} fps, noise ${noise}`, (t) => {
    const s = sweep({ fps, noise });
    t.diagnostic(fmt(s));
    assert.ok(s.misses.length <= misses, s.misses.join('; '));
    assert.ok(s.mean <= mean, `mean ${s.mean.toFixed(2)} > ${mean}`);
    assert.ok(s.p90 <= p90, `p90 ${s.p90.toFixed(2)} > ${p90}`);
    assert.ok(s.max <= max, `max ${s.max.toFixed(2)} > ${max}`);
    assert.ok(Math.abs(s.bias) <= bias, `bias ${s.bias.toFixed(2)}`);
  });
}

test('60 fps realistic noise: most jumps within 1 cm', () => {
  assert.ok(sweep({ fps: 60, noise: 0.008 }).within1 >= 0.8);
});

test('accuracy without pose smoothing (raw landmarks)', (t) => {
  // Raw landmarks: a +0.6 cm bias from taking the max of noisy heel/toe y on a flat foot.
  const s = sweep({ fps: 30, noise: 0.008, smoothing: null });
  t.diagnostic(fmt(s));
  assert.deepEqual(s.misses, []);
  assert.ok(s.mean <= 1.0 && s.max <= 3.8 && Math.abs(s.bias) <= 0.8, fmt(s));
});

test('knee tuck in flight (re-extended before landing) is allowed for', (t) => {
  // Feet no longer follow the hips' parabola, so the detector falls back to the hinge fit.
  const s = sweep({ fps: 30, noise: 0.008, seeds: 10, jump: { tuck: 0.1 } });
  t.diagnostic(fmt(s));
  assert.ok(s.misses.length <= 2, s.misses.join('; '));
  assert.ok(s.mean <= 2.0 && s.max <= 3.8, fmt(s));
});
