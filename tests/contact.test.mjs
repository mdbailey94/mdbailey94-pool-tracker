import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactTimes } from '../src/contact.js';
import { score, errorStats } from './support/score.mjs';
import { scene } from './support/scene.mjs';
import { makeScene } from './support/scenarios.mjs';
import { runTrace } from '../tools/run-trace.mjs';

// One foot path, made by hand: standing, a clean arc, standing. y grows downward.
const L = 0.5, BEND = 9.80665 / (2 * 1.35);
function clean({ fps, a = 1, T = 0.5, phase = 0, point = 0, trail = 0 }) {
  const s = [];
  for (let t = a - 0.5 + phase / fps; t < a + T + 0.4; t += 1 / fps) {
    const tau = t - a, up = tau > 0 && tau < T;
    const y = 0.9 - L * (up ? BEND * tau * (T - tau) - trail * (1 - tau / T) * Math.min(1, tau / 0.08) : 0);
    s.push({ t, l: y, r: y, pl: 0.01 + (up ? point * L : 0), pr: 0.01 + (up ? point * L : 0) });
  }
  const air = s.filter((q) => q.l < 0.9 - 0.03 * L);
  return { samples: s, base: { l: 0.9, r: 0.9, pl: 0.01, pr: 0.01, L }, first: air[0].t, last: air.at(-1).t };
}

test('contactTimes: finds both moments between frames, down to 10 frames a second', () => {
  for (const fps of [60, 30, 15, 10]) for (const phase of [0, 0.25, 0.5, 0.75]) {
    const r = contactTimes(clean({ fps, phase }));
    assert.ok(Math.abs(r.takeoffT - 1) < 0.006 && Math.abs(r.landingT - 1.5) < 0.006, `${fps} fps, phase ${phase}: ${r.takeoffT} ${r.landingT}`);
  }
});

test('contactTimes: a pointing foot that starts up slowly left the floor earlier than it looks', () => {
  const slow = { fps: 30, trail: 0.03 };
  const told = contactTimes(clean({ ...slow, point: 0.114 })), untold = contactTimes(clean(slow));
  assert.ok(untold.takeoffT - 1 > 0.008, `without the pointing it reads late: ${untold.takeoffT}`);
  assert.ok(Math.abs(told.takeoffT - 1) < 0.008, `with it, about right: ${told.takeoffT}`);
});

test('contactTimes: played backwards, the times mirror', () => {
  const c = clean({ fps: 30, trail: 0.03, point: 0.114 }), f = contactTimes(c);
  const r = contactTimes({ ...c, samples: c.samples.map((s) => ({ ...s, t: -s.t })).reverse(), first: -c.last, last: -c.first, backwards: true });
  assert.ok(Math.abs(-r.landingT - f.takeoffT) < 0.003 && Math.abs(-r.takeoffT - f.landingT) < 0.003, `${-r.landingT} ${f.takeoffT}`);
});

test('contactTimes: needs standing frames on both sides', () => {
  const c = clean({ fps: 30 });
  assert.equal(contactTimes({ ...c, samples: c.samples.filter((s) => s.t >= c.first) }), null);
  assert.equal(contactTimes({ ...c, samples: c.samples.filter((s) => s.t <= c.last) }), null);
});

test('live at 15 and 10 frames a second: jumps are found and read about right', () => {
  for (const fps of [15, 10]) {
    const s = scene(makeScene('front, one after another', { seed: 7, fps })), r = score(runTrace(s).jumps, s.truth), e = errorStats(r.errors);
    assert.equal(r.falseJumps.length, 0);
    assert.ok(r.detected >= 0.9 * r.jumps, `${fps} fps: ${r.detected} of ${r.jumps}`);
    assert.ok(e.meanAbs < 2, `${fps} fps: mean ${e.meanAbs}`);
  }
});
