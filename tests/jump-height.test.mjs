import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heightFromFlightTime, estimateHeight, JumpDetector, analyseRecording } from '../src/jump.js';
import { simulate, run } from './support/jump-sim.mjs';
import { stand } from './support/jumps.mjs';

// ---- height estimate: posture adjustments and the 95% range

test('estimateHeight: plain flight time when posture matches, adjusted when it does not', () => {
  const T = 0.6, flight = heightFromFlightTime(T);
  const clean = estimateHeight({ flightTime: T, frames: 36, dropM: 0.005, foldM: 0 });
  assert.equal(clean.heightM, flight);
  assert.equal(clean.bentLandingM, 0);
  assert.equal(clean.tuckM, 0);
  assert.ok(clean.lowM < flight && flight < clean.highM);
  // Hips 10 cm lower at landing: about a third of that comes off, and the range widens.
  const bent = estimateHeight({ flightTime: T, frames: 36, dropM: 0.1, foldM: 0 });
  assert.ok(bent.heightM < flight - 0.02 && bent.heightM > flight - 0.04, `${bent.heightM} vs ${flight}`);
  assert.equal(bent.flightHeightM, flight);
  assert.ok(bent.highM - bent.lowM > clean.highM - clean.lowM);
  // Hips lower at takeoff than landing is noted elsewhere but not adjusted for.
  assert.equal(estimateHeight({ flightTime: T, frames: 36, dropM: -0.1, foldM: 0 }).heightM, flight);
  // Knees tucked: a little is added back.
  assert.ok(estimateHeight({ flightTime: T, frames: 36, dropM: 0, foldM: 0.08 }).heightM > flight);
  // Fewer frames in the air means a wider range; so does not being able to check posture.
  const few = estimateHeight({ flightTime: T, frames: 9, dropM: 0, foldM: 0 });
  assert.ok(few.highM - few.lowM > clean.highM - clean.lowM);
  const blind = estimateHeight({ flightTime: T, frames: 36, dropM: NaN, foldM: NaN });
  assert.ok(blind.highM - blind.lowM > clean.highM - clean.lowM);
  assert.ok(estimateHeight({ flightTime: 0.16, frames: 3, dropM: 0.2, foldM: 0 }).lowM >= 0);
});

// The claim behind "95% range": across clean jumps, tucks and bent landings, the true
// height falls inside the reported range at least that often, and the reported height
// is closer to the truth than flight time alone when the landing is bent.
test('95% range holds the true height; bent landings and tucks are corrected', (t) => {
  const CONDS = { clean: {}, 'tuck 5 cm': { tuck: 0.05 }, 'tuck 10 cm': { tuck: 0.1 }, 'bend 5 cm': { landBend: 0.05 }, 'bend 10 cm': { landBend: 0.1 }, 'bend 15 cm': { landBend: 0.15 } };
  let inside = 0, n = 0;
  for (const [name, jump] of Object.entries(CONDS)) {
    const adj = [], raw = [];
    let hit = 0, m = 0, missed = 0;
    for (const fps of [30, 60, 120]) for (const h of [0.25, 0.4, 0.55]) for (let seed = 1; seed <= 6; seed++) {
      const { samples, truth } = simulate({ seed: seed * 53 + fps + Math.round(h * 100), fps, noise: 0.008, smoothing: {}, script: [stand(1.2), { type: 'jump', height: h, ...jump }, stand(1)] });
      const j = analyseRecording(samples).jumps[0];
      // A deep bend on a small jump at a low frame rate can be too distorted to accept.
      if (!j) { missed++; continue; }
      const true_ = truth[0].heightM;
      adj.push((j.heightM - true_) * 100);
      raw.push((j.flightHeightM - true_) * 100);
      if (j.lowM <= true_ && true_ <= j.highM) hit++;
      m++;
    }
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    t.diagnostic(`${name}: reported ${mean(adj).toFixed(1)} cm off on average (flight time alone ${mean(raw).toFixed(1)}), true height inside the range ${Math.round((100 * hit) / m)}%`);
    assert.ok(missed <= (/bend 15/.test(name) ? 3 : 0), `${name}: ${missed} jumps not found`);
    assert.ok(hit / m >= 0.9, `${name}: only ${hit}/${m} inside the range`);
    assert.ok(Math.abs(mean(adj)) < 1.2, `${name}: reported height off by ${mean(adj).toFixed(2)} cm on average`);
    if (/bend 1/.test(name)) assert.ok(Math.abs(mean(adj)) < Math.abs(mean(raw)) / 3, `${name}: ${mean(adj)} vs ${mean(raw)}`);
    inside += hit; n += m;
  }
  assert.ok(inside / n >= 0.95, `overall ${inside}/${n} inside the range`);
});

// ---- head rise: a second measure that ignores the feet and the landing

test('head rise: close to the true rise at high frame rates, and blind to a bent landing', (t) => {
  for (const [fps, tol] of [[120, 1.5], [60, 2.2]]) for (const [name, jump] of [['clean', {}], ['bent landing', { landBend: 0.1 }]]) {
    const errs = [];
    for (const h of [0.25, 0.4, 0.55]) for (let seed = 1; seed <= 8; seed++) {
      const { samples, truth } = simulate({ seed: seed * 71 + fps, fps, noise: 0.008, smoothing: {}, script: [stand(1.2), { type: 'jump', height: h, ...jump }, stand(1)] });
      const j = run(new JumpDetector(), samples).jumps[0];
      assert.ok(j && Number.isFinite(j.headRiseM), `${fps} fps ${name} ${h} m seed ${seed}: no head rise`);
      assert.ok(j.headRiseSdM > 0);
      // The head counts the rise onto the toes, so it is compared with that, not with flight height.
      errs.push((j.headRiseM - truth[0].riseM) * 100);
    }
    const mean = errs.reduce((a, b) => a + Math.abs(b), 0) / errs.length;
    t.diagnostic(`${fps} fps ${name}: head rise off by ${mean.toFixed(2)} cm on average, worst ${Math.max(...errs.map(Math.abs)).toFixed(1)} cm`);
    assert.ok(mean < tol, `${fps} fps ${name}: mean error ${mean.toFixed(2)} cm`);
  }
});

test('head rise: not reported without a head in view or a standing-tall reference', () => {
  const script = [stand(1.2), { type: 'jump', height: 0.4 }, stand(1)];
  // Head out of the picture: the jump is still measured from the legs.
  const blind = run(new JumpDetector(), simulate({ seed: 3, fps: 60, noise: 0.008, smoothing: {}, head: false, script }).samples).jumps[0];
  assert.ok(blind && blind.heightM > 0.3 && Number.isNaN(blind.headRiseM));
  // Reference taken with bent knees: the detector is told the legs are not straight.
  const crouched = simulate({ seed: 3, fps: 60, noise: 0.008, smoothing: {}, script }).samples.map((s) => ({ ...s, stretch: 0.85 }));
  assert.ok(Number.isNaN(run(new JumpDetector(), crouched).jumps[0].headRiseM));
  // Clip that starts mid-crouch: only the reverse pass sees the jump, and seen backwards
  // the "standing" before it is the recovery after landing, so no head rise is given.
  const { samples, truth } = simulate({ seed: 3, fps: 60, noise: 0.008, smoothing: {}, script });
  const late = analyseRecording(samples.filter((s) => s.t >= truth[0].takeoffT - 0.2)).jumps[0];
  assert.ok(late && Math.abs(late.heightM - 0.4) < 0.04 && Number.isNaN(late.headRiseM));
  // The whole clip: forward pass has the reference, so the figure survives the merge.
  assert.ok(Number.isFinite(analyseRecording(samples).jumps[0].headRiseM));
});

// ---- push-off: the rise between standing tall and takeoff, which flight time leaves out

test('push-off rise: measured from standing tall to takeoff, added in the jump-and-reach figure', () => {
  for (const fps of [60, 120]) for (const heelRise of [0.04, 0.07, 0.1]) {
    const errs = [];
    for (const h of [0.25, 0.4, 0.55]) for (let seed = 1; seed <= 6; seed++) {
      const { samples, truth } = simulate({ seed: seed * 41 + fps, fps, noise: 0.008, smoothing: {}, script: [stand(1.5), { type: 'jump', height: h, heelRise }, stand(1.2)] });
      const j = run(new JumpDetector(), samples).jumps[0];
      assert.ok(j && Number.isFinite(j.pushOffM), `${fps} fps heels ${heelRise} seed ${seed}: no push-off`);
      assert.ok(Math.abs(j.reachM - (j.heightM + j.pushOffM)) < 1e-12);
      assert.ok(j.reachLowM <= j.reachM && j.reachM <= j.reachHighM);
      errs.push(j.reachM - truth[0].riseM); // riseM: from standing tall to the top
    }
    const mean = errs.reduce((a, b) => a + Math.abs(b), 0) / errs.length;
    assert.ok(mean < 0.02, `${fps} fps heels ${heelRise}: off by ${(mean * 100).toFixed(1)} cm on average`);
  }
  // Seen only backwards (clip starts mid-crouch), there is no standing-tall reference.
  const { samples, truth } = simulate({ seed: 9, fps: 60, noise: 0.008, smoothing: {}, script: [stand(1.5), { type: 'jump', height: 0.4 }, stand(1.2)] });
  const late = analyseRecording(samples.filter((s) => s.t >= truth[0].takeoffT - 0.2)).jumps[0];
  assert.ok(late && Number.isNaN(late.pushOffM) && Number.isNaN(late.reachM));
});
