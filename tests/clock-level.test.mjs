import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameClock, frameRate, steadiness } from '../src/clock.js';
import { focalLength, levelPose } from '../src/level.js';
import { cropFor } from '../src/replay.js';
import { rng } from './support/jump-sim.mjs';

test('steadiness: finds the frame spacing and the wobble, through skipped frames', () => {
  const u = rng(3), times = [];
  for (let i = 0; i < 90; i++) if (u() > 0.15) times.push(i / 60 + 0.002 * u.normal());
  const { interval, jitter } = steadiness(times);
  assert.ok(Math.abs(interval - 1 / 60) < 2e-4, `interval ${interval}`);
  assert.ok(jitter > 0.001 && jitter < 0.003, `jitter ${jitter}`);
});

test('frameRate: right even when the file rounds its times to the millisecond', () => {
  for (const fps of [24, 25, 30, 50, 60, 120, 240]) for (let from = 0; from < 20; from++) {
    const times = Array.from({ length: 11 }, (_, i) => Math.round((1000 * (from + i)) / fps) / 1000);
    assert.equal(frameRate(times), fps, `${fps} fps from frame ${from}: ${frameRate(times)}`);
  }
  assert.equal(frameRate([0, 0.1]), null);
});

test('FrameClock: keeps the steadiest clock, and time never jumps when it changes', () => {
  const u = rng(5), clock = new FrameClock(), out = [];
  for (let i = 0; i < 200; i++) {
    const t = i / 30;
    // media is stamped on arrival and wobbles; capture is exact but starts elsewhere.
    out.push(clock.tick({ media: 7 + t + 0.004 * u(), capture: 100 + t, display: 9 + t * 1.5 }));
  }
  assert.equal(clock.name, 'capture');
  const gaps = out.slice(1).map((t, i) => t - out[i]);
  assert.ok(gaps.every((g) => g > 0.02 && g < 0.05), 'a gap at the change of clock');
  gaps.slice(60).forEach((g) => assert.ok(Math.abs(g - 1 / 30) < 1e-9));
  assert.ok(Math.abs(clock.fps - 30) < 0.5, `fps ${clock.fps}`);
});

test('FrameClock: a repeated frame gives no time, and one steady clock is left alone', () => {
  const clock = new FrameClock();
  assert.equal(clock.tick({ media: 1 }), 1);
  assert.equal(clock.tick({ media: 1 }), null);
  for (let i = 2; i < 80; i++) clock.tick({ media: i / 30 + 1, page: i / 30 + 5 + (i % 2) * 0.006 });
  assert.equal(clock.name, 'media');
});

test('levelPose: undoes a lean and a turn exactly, at any distance', () => {
  const aspect = 16 / 9, focal = focalLength(aspect, 70), T = (17 * Math.PI) / 180, R = (6 * Math.PI) / 180;
  const height = (y, depth, tilt, roll, x) => {
    const zc = depth * Math.cos(tilt) + y * Math.sin(tilt), yc = y * Math.cos(tilt) - depth * Math.sin(tilt);
    const u = (focal * x) / zc, v = (focal * yc) / zc;
    return { x: 0.5 + (u * Math.cos(roll) + v * Math.sin(roll)) / aspect, y: 0.5 - (v * Math.cos(roll) - u * Math.sin(roll)), visibility: 1 };
  };
  for (const [x, y, z] of [[-1, 0.1, 3], [0.4, 1.7, 3.5], [1.2, 0.9, 5]]) {
    const [got] = levelPose([height(y, z, T, R, x)], { aspect, tilt: 17, roll: 6, focal });
    assert.ok(Math.abs(got.x - (0.5 * aspect + (focal * x) / z)) < 1e-9 && Math.abs(got.y - (0.5 - (focal * y) / z)) < 1e-9, JSON.stringify(got));
  }
});

test('cropFor: the athlete fills the replay and it stays inside the picture', () => {
  for (const box of [{ x0: 0.4, x1: 0.55, y0: 0.2, y1: 0.9 }, { x0: 0, x1: 0.1, y0: 0, y1: 1 }, { x0: 0.3, x1: 0.9, y0: 0.5, y1: 0.6 }]) {
    const c = cropFor(box, 480, 270);
    assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= 480.001 && c.y + c.h <= 270.001, JSON.stringify(c));
    assert.ok(Math.abs(c.w / c.h - 0.75) < 1e-9);
  }
});
