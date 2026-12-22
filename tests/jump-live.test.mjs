import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { G, heightFromFlightTime, JumpDetector } from '../src/jump.js';
import { simulate, run } from './support/jump-sim.mjs';
import { stand, NON_JUMPS } from './support/jumps.mjs';

test('heightFromFlightTime', () => {
  assert.equal(G, 9.80665);
  assert.equal(heightFromFlightTime(0), 0);
  assert.ok(Math.abs(heightFromFlightTime(0.5) - 0.306458) < 1e-6);
  // Round trip with the take-off speed of a 40 cm jump: T = 2·sqrt(2gh)/g.
  const T = (2 * Math.sqrt(2 * G * 0.4)) / G;
  assert.ok(Math.abs(heightFromFlightTime(T) - 0.4) < 1e-12);
  assert.ok(Number.isNaN(heightFromFlightTime(-0.1)));
  assert.ok(Number.isNaN(heightFromFlightTime(NaN)));
});

// --- things that are not jumps ---

for (const [name, script] of Object.entries(NON_JUMPS)) {
  test(`no jump reported: ${name}`, () => {
    for (const fps of [15, 30, 60]) for (const smoothing of [{}, null]) for (let seed = 1; seed <= 8; seed++) {
      const { samples } = simulate({ seed, fps, noise: 0.008, smoothing, script });
      const { jumps } = run(new JumpDetector(), samples);
      assert.equal(jumps.length, 0, `${fps} fps seed ${seed} smoothing ${!!smoothing}: ${JSON.stringify(jumps[0])}`);
    }
  });
}

// --- streams with jumps ---

test('repeated jumps in one stream, hands-free', () => {
  const script = [stand(), { type: 'jump', height: 0.3 }, stand(0.4), { type: 'jump', height: 0.45 }, { type: 'jump', height: 0.2 }, stand(1)];
  for (const fps of [15, 30, 60]) for (let seed = 1; seed <= 6; seed++) {
    const { samples, truth } = simulate({ seed, fps, noise: 0.008, script });
    const { jumps, statuses } = run(new JumpDetector(), samples);
    assert.equal(jumps.length, 3, `${fps} fps seed ${seed}`);
    jumps.forEach((j, i) => {
      assert.ok(Math.abs(j.heightM - truth[i].heightM) < 0.045, `${fps} fps seed ${seed} jump ${i}: ${j.heightM} vs ${truth[i].heightM}`);
      assert.ok(Math.abs(j.takeoffT - truth[i].takeoffT) < 0.04);
    });
    assert.equal(statuses.at(-1), 'ready');
  }
});

test('status: no-person, settling, ready, airborne', () => {
  const det = new JumpDetector();
  assert.equal(det.push({ t: 0, visible: false, footL: NaN, footR: NaN, hipY: NaN, bodyLen: NaN }).status, 'no-person');
  assert.equal(det.push({ t: 1, visible: false, footL: NaN, footR: NaN, hipY: NaN, bodyLen: NaN }).status, 'no-person');
  const { samples, truth } = simulate({ seed: 3, fps: 30, script: [stand(1.5), { type: 'jump', height: 0.4 }, stand(1)], t0: 2 });
  const statuses = samples.map((s) => [s.t, det.push(s).status]);
  assert.equal(statuses[0][1], 'settling');
  assert.ok(statuses.some(([t, st]) => st === 'ready' && t < truth[0].takeoffT));
  assert.ok(statuses.filter(([t]) => t > truth[0].takeoffT + 0.1 && t < truth[0].landingT - 0.1).every(([, st]) => st === 'airborne'));
  assert.equal(statuses.at(-1)[1], 'ready');
});

test('a dropped frame or two mid-flight keeps the jump, and says so', () => {
  for (const fps of [30, 60]) for (let seed = 1; seed <= 8; seed++) {
    const { samples, truth } = simulate({ seed, fps, noise: 0.008, script: [stand(), { type: 'jump', height: 0.4 }, stand(1)] });
    let k = 0;
    for (const s of samples) {
      if (s.t > truth[0].takeoffT + 0.15 && k < 1 + (seed % 2)) {
        Object.assign(s, { visible: false, footL: NaN, footR: NaN, hipY: NaN, bodyLen: NaN });
        k++;
      }
    }
    const { jumps } = run(new JumpDetector(), samples);
    assert.equal(jumps.length, 1, `${fps} fps seed ${seed}`);
    assert.ok(Math.abs(jumps[0].heightM - 0.4) < 0.03, `${fps} fps seed ${seed}: ${jumps[0].heightM}`);
    assert.notEqual(jumps[0].confidence, 'high');
    assert.ok(jumps[0].flags.some((f) => f.code === 'dropout'));
  }
});

test('bent-knee landing lowers confidence, says why, and is adjusted for', () => {
  for (const fps of [15, 30, 60]) {
    let adj = 0, raw = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { samples, truth } = simulate({ seed, fps, noise: 0.008, script: [stand(), { type: 'jump', height: 0.4, landBend: 0.12 }, stand(1)] });
      const { jumps } = run(new JumpDetector(), samples);
      assert.equal(jumps.length, 1);
      const j = jumps[0], h = truth[0].heightM;
      assert.notEqual(j.confidence, 'high', `${fps} fps seed ${seed}`);
      assert.ok(j.flags.some((f) => f.code === 'bent-landing'));
      // The fall really is longer than the rise, so flight time alone reads high; the
      // reported height takes the hips' drop off, and its range holds the true height.
      assert.ok(j.bentLandingM < -0.02, `${fps} fps seed ${seed}: adjustment ${j.bentLandingM}`);
      assert.ok(j.lowM <= h && h <= j.highM, `${fps} fps seed ${seed}: ${h} outside ${j.lowM}–${j.highM}`);
      adj += Math.abs(j.heightM - h) / 6;
      raw += Math.abs(j.flightHeightM - h) / 6;
    }
    assert.ok(raw > 0.03, `${fps} fps: flight time alone is only ${raw} m off`);
    assert.ok(adj < raw / 2, `${fps} fps: adjusted ${adj} m off vs ${raw} m for flight time alone`);
  }
});

test('symmetric jumps are mostly high confidence with no flags', () => {
  let high = 0, n = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { samples } = simulate({ seed, fps: 30, noise: 0.008, script: [stand(), { type: 'jump', height: 0.35 }, stand(1)] });
    const j = run(new JumpDetector(), samples).jumps[0];
    n++;
    if (j.confidence === 'high' && j.flags.length === 0) high++;
  }
  assert.ok(high / n >= 0.85, `${high}/${n}`);
});

test('re-settles after walking to a new spot, then measures', () => {
  for (const fps of [15, 30, 60]) for (let seed = 1; seed <= 6; seed++) {
    const { samples, truth } = simulate({
      seed, fps, noise: 0.008,
      script: [stand(), { type: 'walk', to: 3.8, dur: 2 }, stand(1.2), { type: 'jump', height: 0.35 }, stand(1)],
    });
    const { jumps } = run(new JumpDetector(), samples);
    assert.equal(jumps.length, 1, `${fps} fps seed ${seed}`);
    assert.ok(Math.abs(jumps[0].heightM - truth[0].heightM) < 0.035, `${fps} fps seed ${seed}: ${jumps[0].heightM}`);
  }
});

test('landing a little forward still counts, and says so', () => {
  const { samples, truth } = simulate({ seed: 2, fps: 30, noise: 0.008, script: [stand(), { type: 'jump', height: 0.4, forward: 0.15 }, stand(1)] });
  const { jumps } = run(new JumpDetector(), samples);
  assert.equal(jumps.length, 1);
  assert.ok(Math.abs(jumps[0].heightM - truth[0].heightM) < 0.03);
  assert.ok(jumps[0].flags.some((f) => f.code === 'moved'));
});

// --- real MediaPipe trace: a photo moved rigidly on a gravity parabola, flight exactly 0.600 s ---

const FIXTURE = process.env.JUMP_TRACE ?? new URL('./fixtures/pose-trace-60fps.json', import.meta.url);
test('real pose trace: flight time 0.600 s', { skip: !existsSync(FIXTURE) && 'fixture tests/fixtures/pose-trace-60fps.json not present' }, () => {
  const trace = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  // Full rate within ±3 ms; every 2nd sample (30 fps) ±5 ms; every 4th (15 fps) ±12 ms, i.e.
  // about ±1.5 cm at this height: at 15 fps one frame is 67 ms and the fit has ~8 points.
  for (const [k, tol] of [[1, 0.003], [2, 0.005], [4, 0.012]]) {
    for (let off = 0; off < k; off++) {
      const { jumps } = run(new JumpDetector(), trace.filter((_, i) => i % k === off));
      assert.equal(jumps.length, 1, `every ${k}th from ${off}`);
      const T = jumps[0].flightTime;
      assert.ok(Math.abs(T - 0.6) <= tol, `every ${k}th from ${off}: T = ${T.toFixed(4)}`);
      assert.equal(jumps[0].confidence, 'high');
    }
  }
});

// A flight that has already landed must survive the stream ending, or sight being lost,
// before the post-landing window has passed (a tightly trimmed clip; stepping out of view).
test('a landed jump is kept when the stream ends or sight is lost just after landing', () => {
  for (const fps of [30, 60]) for (let seed = 1; seed <= 5; seed++) {
    const { samples, truth } = simulate({ seed: 40 + seed + fps, fps, noise: 0.004, script: [stand(1.2), { type: 'jump', height: 0.4 }, stand(1)] });
    const cut = truth[0].landingT + 0.12;
    const head = samples.filter((s) => s.t <= cut);

    // Clip ends 0.12 s after touchdown: nothing from push, the jump comes from flush().
    const a = new JumpDetector();
    const pushed = head.map((s) => a.push(s).jump).filter(Boolean);
    assert.equal(pushed.length, 0, 'jump should still be pending');
    const flushed = a.flush();
    assert.ok(flushed, `fps ${fps} seed ${seed}: flush returned no jump (${a.lastReject})`);
    assert.ok(Math.abs(flushed.heightM - truth[0].heightM) < 0.04, `flush height off: ${flushed.heightM} vs ${truth[0].heightM}`);
    assert.equal(a.flush(), null, 'flush must not report the same jump twice');

    // Sight lost 0.12 s after touchdown for half a second: the jump is reported, not dropped.
    const b = new JumpDetector();
    const blank = (t) => ({ t, footL: NaN, footR: NaN, hipY: NaN, bodyLen: NaN, visible: false });
    const gapped = [...head, ...samples.filter((s) => s.t > cut && s.t <= cut + 0.5).map((s) => blank(s.t)), ...samples.filter((s) => s.t > cut + 0.5)];
    const { jumps } = run(b, gapped);
    assert.equal(jumps.length, 1, `fps ${fps} seed ${seed}: expected 1 jump after losing sight, got ${jumps.length} (${b.lastReject})`);
  }
});

test('a jump seen in under four frames is never better than low confidence', () => {
  for (const fps of [8, 10]) for (let seed = 1; seed <= 10; seed++) {
    const { samples } = simulate({ seed: 900 + seed + fps, fps, noise: 0.004, script: [stand(1.5), { type: 'jump', height: 0.2 }, stand(1.5)] });
    const { jumps } = run(new JumpDetector(), samples);
    for (const j of jumps) {
      const frames = samples.filter((s) => s.t > j.takeoffT && s.t < j.landingT).length;
      if (frames < 4) assert.equal(j.confidence, 'low', `fps ${fps} seed ${seed}: ${frames} frames in the air but ${j.confidence}`);
    }
  }
});
