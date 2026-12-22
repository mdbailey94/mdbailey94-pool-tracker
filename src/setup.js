// Is the phone in a good place, and is each athlete? Everything the Setup screen says.
// Pure (no DOM), so it is tested in Node.

import { expectedError } from './jump.js';

// ---- where an athlete stands

const HEADROOM = 0.45; // how far the hips rise in a good jump, in body lengths
const SMALL = 0.24; // smallest useful body (shoulder to ankle), in picture heights
const EDGE = 0.05; // hips this close to the side of the picture will drift out of it
const CROWDED = 0.5; // neighbours nearer than this (in body lengths) hide each other

// What an athlete should do before jumping: null when well placed. Short enough to read
// from three metres. The first problem is the one to fix first. slot: from Engine.slots;
// others: the other athletes' slots.
export function placementHint(slot, others, aspect) {
  const { body, sample } = slot;
  if (!body) return 'Step in';
  const feet = Math.max(...[29, 30, 31, 32].map((k) => body.raw[k].y));
  if (feet > 0.985) return 'Step back';
  if (!sample.visible) return 'Show your feet';
  if ((body.raw[23].y + body.raw[24].y) / 2 - HEADROOM * sample.bodyLen < 0.02) return 'Step back';
  if (sample.bodyLen < SMALL) return 'Come closer';
  if (body.x < EDGE * aspect || body.x > (1 - EDGE) * aspect) return 'Move in';
  if (others.some((o) => o.body && Math.abs(o.body.x - body.x) < CROWDED * Math.max(o.body.size, body.size))) return 'Spread out';
  return null;
}

// Which way an athlete faces, from how wide the shoulders look for the length of the trunk.
export function facing(P) {
  const wide = Math.abs(P[11].x - P[12].x), long = Math.abs((P[23].y + P[24].y) / 2 - (P[11].y + P[12].y) / 2);
  const r = wide / long;
  return r > 0.55 ? 'front' : r > 0.25 ? 'diagonal' : 'side';
}

// ---- how the phone leans

const RAD = Math.PI / 180;

// From the browser's device orientation angles (degrees; beta = front-back tilt,
// gamma = left-right tilt). With R = Rz(alpha)·Rx(beta)·Ry(gamma), the device's
// axes have these upward components: x: -cosβ·sinγ, y: sinβ, z: cosβ·cosγ.
// (alpha, the compass heading, does not affect any of them.)
const upOf = (beta, gamma) => ({
  x: -Math.cos(beta * RAD) * Math.sin(gamma * RAD),
  y: Math.sin(beta * RAD),
  z: Math.cos(beta * RAD) * Math.cos(gamma * RAD),
});

// How far above the horizon the camera points, in degrees: 0 = level, 90 = straight
// up. The rear camera looks out of the back of the phone (-z), the front one out of
// the screen (+z). Holds in any screen orientation.
export function cameraElevation(beta, gamma, facing = 'environment') {
  const z = upOf(beta, gamma).z;
  return Math.asin(Math.max(-1, Math.min(1, facing === 'user' ? z : -z))) / RAD;
}

// How far the picture's horizon is from level, in degrees (0 = level). screenAngle
// is screen.orientation.angle: 0 portrait, 90 or 270 landscape. Folded into
// (-90, 90] so that it does not matter which way round the phone was turned.
export function cameraRoll(beta, gamma, screenAngle = 0) {
  const up = upOf(beta, gamma), a = screenAngle * RAD;
  const right = Math.cos(a) * up.x + Math.sin(a) * up.y; // picture's right edge, upward part
  const top = -Math.sin(a) * up.x + Math.cos(a) * up.y; // picture's top edge, upward part
  let roll = Math.atan2(right, top) / RAD;
  if (roll > 90) roll -= 180;
  if (roll <= -90) roll += 180;
  return roll;
}

// The same, without needing to know which way the screen is turned: the picture is
// either upright or on its side, and whichever reading is nearer level is the one
// that applies. Browsers and tablets disagree about the screen angle they report, so
// this is what the gauge uses.
export function horizonTilt(beta, gamma) {
  const upright = cameraRoll(beta, gamma, 0), sideways = cameraRoll(beta, gamma, 90);
  return Math.abs(upright) <= Math.abs(sideways) ? upright : sideways;
}

// ---- the setup as a whole

export const LIMITS = {
  fps: { poor: 20, fair: 27 }, // frames measured per second
  lean: { up: 40, down: 30 }, // degrees; beyond this feet and floor are too foreshortened
  roll: 20,
  dark: 38, // mean brightness, 0 to 255
  moved: 3, // degrees the phone may shift once the session is running
};

// What is wrong with the phone's position, worst first: [{ level: 'poor' | 'fair', text, fix,
// kind }]. 'poor' means jumps cannot be measured properly: fix says what to do about it, in a
// few words, and kind which drawing shows it. Unknown values are left out.
export function phoneIssues({ fps, elevation, roll, light, startElevation } = {}) {
  const issues = [], add = (level, text, fix, kind) => issues.push({ level, text, fix, kind });
  if (light < LIMITS.dark) add('poor', 'Too dark to measure', 'Add more light', 'light');
  if (elevation > LIMITS.lean.up) add('poor', 'Phone leans back too far to measure', 'Stand the phone up more', 'lean');
  if (elevation < -LIMITS.lean.down) add('poor', 'Phone points too far down to measure', 'Lean the phone back more', 'lean');
  if (Math.abs(roll) > LIMITS.roll) add('poor', 'Phone is crooked', 'Level the phone', 'roll');
  if (fps < LIMITS.fps.poor) add('poor', `Only ${Math.round(fps)} frames a second: too few to measure`, 'Film it and measure the video', 'fps');
  else if (fps < LIMITS.fps.fair) add('fair', `${Math.round(fps)} frames a second: less precise`);
  if (Math.abs(elevation - startElevation) > LIMITS.moved) add('fair', 'The phone has moved. Check the picture');
  return issues.sort((a, b) => (a.level === 'poor' ? 0 : 1) - (b.level === 'poor' ? 0 : 1));
}

// Expected error of a typical 40 cm jump at this frame rate, in metres (95 in 100 jumps).
export const errorAt = (fps) => expectedError(0.4, fps);
