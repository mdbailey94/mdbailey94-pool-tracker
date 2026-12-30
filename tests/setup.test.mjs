import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraElevation, cameraRoll, errorAt, facing, horizonTilt, phoneIssues, placementHint } from '../src/setup.js';
import { findWideCamera } from '../src/capture.js';
import { Engine } from '../src/engine.js';

const ASPECT = 16 / 9;

// A standing body: 33 landmarks, hips at (cx, hipY); size = thigh + shank in frame heights.
function body({ cx = 0.5, hipY = 0.5, size = 0.28, vis = 0.9, turn = 1 } = {}) {
  const P = new Array(33).fill(null).map(() => ({ x: cx, y: hipY - size * 1.15, visibility: 0.9 }));
  const put = (i, dx, y, v = 0.95) => { P[i] = { x: cx + (dx * turn) / ASPECT, y, visibility: v }; };
  for (const [side, [sh, hip, knee, ankle, heel, toe]] of [[-1, [11, 23, 25, 27, 29, 31]], [1, [12, 24, 26, 28, 30, 32]]]) {
    put(sh, side * 0.062, hipY - size * 0.62);
    put(hip, side * 0.04, hipY);
    put(knee, side * 0.04, hipY + size / 2, vis);
    put(ankle, side * 0.04, hipY + size, vis);
    put(heel, side * 0.04, hipY + size + 0.02, vis);
    put(toe, side * 0.04, hipY + size + 0.03, vis);
  }
  return P;
}
const slotsFor = (bodies, athletes = bodies.length) => new Engine({ athletes, aspect: ASPECT }).frame({ t: 0, poses: bodies, tilt: 0 }).slots;
const hint = (slots, i = 0) => placementHint(slots[i], slots.filter((_, k) => k !== i), ASPECT);

test('placementHint: says what to fix, or nothing when the athlete is well placed', () => {
  assert.equal(hint(slotsFor([body()])), null);
  assert.equal(hint(slotsFor([], 1)), 'Step in');
  assert.equal(hint(slotsFor([body({ hipY: 0.72 })])), 'Step back'); // feet at the bottom edge
  assert.equal(hint(slotsFor([body({ hipY: 0.18 })])), 'Step back'); // no room to jump
  assert.equal(hint(slotsFor([body({ vis: 0.2 })])), 'Show your feet');
  assert.equal(hint(slotsFor([body({ size: 0.12 })])), 'Come closer');
  assert.equal(hint(slotsFor([body({ cx: 0.03 })])), 'Move in');
  const crowd = slotsFor([body({ cx: 0.4 }), body({ cx: 0.5 })]);
  assert.deepEqual([hint(crowd, 0), hint(crowd, 1)], ['Spread out', 'Spread out']);
  const line = slotsFor([body({ cx: 0.2 }), body({ cx: 0.5 }), body({ cx: 0.8 })]);
  assert.deepEqual([0, 1, 2].map((i) => hint(line, i)), [null, null, null]);
});

test('before the start, athletes are numbered left to right as the viewer sees them', () => {
  const poses = [body({ cx: 0.8 }), body({ cx: 0.2 }), body({ cx: 0.5 })];
  const at = (mirrored) => new Engine({ athletes: 3, aspect: ASPECT, mirrored }).frame({ t: 0, poses, tilt: 0 }).slots.map((s) => s.body.raw[23].x.toFixed(1));
  assert.deepEqual(at(false), ['0.2', '0.5', '0.8']);
  assert.deepEqual(at(true), ['0.8', '0.5', '0.2']); // the front camera shows a mirror image
  // With one missing, the others keep to their own part of the picture.
  const two = new Engine({ athletes: 3, aspect: ASPECT }).frame({ t: 0, poses: poses.slice(0, 2), tilt: 0 }).slots;
  assert.deepEqual(two.map((s) => Boolean(s.body)), [true, false, true]);
});

test('facing: front, diagonal or side-on, from the width of the shoulders', () => {
  assert.deepEqual([1, 0.6, 0.05].map((turn) => facing(new Engine({ aspect: ASPECT }).frame({ t: 0, poses: [body({ turn, size: 0.28 })], tilt: 0 }).slots[0].body.P)), ['front', 'diagonal', 'side']);
});

test('phoneIssues: names what makes a setup too poor to measure, worst first', () => {
  const good = { fps: 60, elevation: 12, roll: 1, light: 120, startElevation: 12 };
  const say = (o) => phoneIssues({ ...good, ...o }).map((i) => `${i.level}: ${i.text}`);
  assert.deepEqual(say({}), []);
  assert.deepEqual(phoneIssues({}), []); // nothing known yet: nothing claimed
  assert.match(say({ fps: 12 })[0], /^poor: Only 12 frames/);
  assert.match(say({ fps: 24 })[0], /^fair: 24 frames/);
  assert.match(say({ elevation: 55 })[0], /^poor: .*leans back/);
  assert.match(say({ elevation: -40 })[0], /^poor: .*down/);
  assert.match(say({ roll: 30 })[0], /^poor: .*crooked/);
  assert.match(say({ light: 10 })[0], /^poor: Too dark/);
  assert.match(say({ elevation: 18 })[0], /^fair: The phone has moved/);
  assert.deepEqual(say({ fps: 24, light: 10 }).map((s) => s.slice(0, 4)), ['poor', 'fair']);
});

test('errorAt: more frames, smaller expected error', () => {
  const e = [24, 30, 60, 120, 240].map(errorAt);
  e.slice(1).forEach((v, i) => assert.ok(v < e[i]));
  // 3 cm was the limit when the range came from simulated athletes. Real ones differ more.
  assert.ok(errorAt(60) < 0.04 && errorAt(60) > 0.01, `60 fps: ${errorAt(60)}`);
});

test('cameraElevation: how far above the horizon the camera looks', () => {
  const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);
  near(cameraElevation(90, 0), 0, 'upright portrait looks level');
  near(cameraElevation(135, 0), 45, 'leaning back 45 in portrait');
  near(cameraElevation(0, 0), -90, 'flat, screen up: rear camera looks at the ground');
  near(cameraElevation(180, 0), 90, 'flat, screen down: rear camera looks straight up');
  near(cameraElevation(45, 0, 'user'), 45, 'front camera looks the other way');
  // Landscape: the phone is on its side (gamma near ±90) and leans about its long edge.
  near(cameraElevation(0, 90), 0, 'upright landscape looks level');
  near(cameraElevation(0, -90), 0, 'upright landscape, other way round');
  near(cameraElevation(0, 135), 45, 'leaning back 45 in landscape');
  near(cameraElevation(0, -76, 'user'), 14, 'front camera, on its side, leaning back');
});

test('phoneIssues: whatever is too poor says what to do about it, and which drawing shows it', () => {
  const good = { fps: 60, elevation: 12, roll: 1, light: 120, startElevation: 12 };
  const first = (o) => { const [i] = phoneIssues({ ...good, ...o }); return [i.level, i.fix, i.kind]; };
  assert.deepEqual(first({ light: 5 }), ['poor', 'Add more light', 'light']);
  assert.deepEqual(first({ elevation: 70 }), ['poor', 'Stand the phone up more', 'lean']);
  assert.deepEqual(first({ elevation: -40 }), ['poor', 'Lean the phone back more', 'lean']);
  assert.deepEqual(first({ roll: 30 }), ['poor', 'Level the phone', 'roll']);
  assert.deepEqual(first({ fps: 12 }), ['poor', 'Film it and measure the video', 'fps']);
});

test('cameraRoll: 0 when the picture is level, either way round', () => {
  const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);
  near(cameraRoll(90, 0, 0), 0, 'portrait, level');
  near(Math.abs(cameraRoll(90, 10, 0)), 0, 'portrait upright: gamma turns about the vertical, not a roll');
  near(cameraRoll(135, 0, 0), 0, 'portrait, leaning back, level');
  near(cameraRoll(0, 90, 90), 0, 'landscape, level');
  near(cameraRoll(0, -90, 270), 0, 'landscape the other way, level');
  near(cameraRoll(0, -90, 90), 0, 'screen angle reported the other way still reads level');
  near(cameraRoll(0, 135, 90), 0, 'landscape, leaning back, level');
  assert.ok(Math.abs(Math.abs(cameraRoll(10, 90, 90)) - 10) < 1e-6, 'landscape with one end 10 degrees up');
  // Without the screen angle: level reads 0 upright or on its side, leaning back or not,
  // and a tilt reads the same either way.
  for (const [b, g] of [[90, 0], [135, 0], [105, 0], [0, 90], [0, -90], [0, 105], [0, 135]]) near(horizonTilt(b, g), 0, `level at beta ${b} gamma ${g}`);
  assert.ok(Math.abs(Math.abs(horizonTilt(10, 90)) - 10) < 1e-6, 'on its side, one end 10 degrees up');
  assert.ok(Math.abs(Math.abs(horizonTilt(90, 8)) - 0) < 1e-6, 'upright, turned about the vertical: still level');
});

test('findWideCamera: picks the rear 0.5x camera by name', () => {
  const cam = (label, deviceId = label) => ({ kind: 'videoinput', label, deviceId });
  const iphone = [cam('Front Camera'), cam('Back Triple Camera'), cam('Back Dual Wide Camera'), cam('Back Ultra Wide Camera'), cam('Back Camera'), cam('Back Telephoto Camera'), { kind: 'audioinput', label: 'Ultra Wide Microphone', deviceId: 'm' }];
  assert.equal(findWideCamera(iphone).label, 'Back Ultra Wide Camera');
  assert.equal(findWideCamera([cam('Back Ultra-Wide Camera')]).label, 'Back Ultra-Wide Camera');
  assert.equal(findWideCamera([cam('Front Ultra Wide Camera'), cam('Back Camera')]), undefined);
  assert.equal(findWideCamera([cam('camera2 0, facing back'), cam('camera2 1, facing front')]), undefined);
  // Before permission is given the names are blank.
  assert.equal(findWideCamera([{ kind: 'videoinput', label: '', deviceId: '' }]), undefined);
  assert.equal(findWideCamera(undefined), undefined);
});
