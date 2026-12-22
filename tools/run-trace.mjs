// Pose traces: what the pose model saw in a clip, as joint positions only. No picture, no
// name, and no face: of the model's face points only the ears are kept (they give the height
// of the head). Runs a trace through the app's measuring core exactly as the app does.

import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { Engine } from '../src/engine.js';

const KEPT = [7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
const round = (v, d) => Number(v.toFixed(d));

// frames: [{ t, poses: [33 x { x, y, visibility }] }] -> a trace that can be written to disk.
export function packTrace({ frames, ...about }) {
  return { version: 2, points: KEPT, ...about, frames: frames.map((f) => ({ t: round(f.t, 5), poses: f.poses.map((P) => KEPT.flatMap((i) => [round(P[i].x, 4), round(P[i].y, 4), round(P[i].visibility, 2)])), ...(f.looks ? { looks: f.looks.map((c) => c && c.map((v) => round(v, 3))) } : {}) })) };
}

function unpackPose(flat, points) {
  const P = new Array(33);
  points.forEach((i, k) => { P[i] = { x: flat[3 * k], y: flat[3 * k + 1], visibility: flat[3 * k + 2] }; });
  for (let i = 0; i < 33; i++) P[i] ??= { ...P[i < 11 ? 7 + (i % 2) : 15 + ((i + 1) % 2)], visibility: 0 }; // face and fingers: at the ear or wrist
  return P;
}

export const unpackTrace = (trace) => ({ ...trace, frames: trace.frames.map((f) => ({ ...f, poses: f.poses.map((p) => unpackPose(p, trace.points)) })) });

export function readTrace(file) {
  const raw = readFileSync(file), trace = JSON.parse(raw[0] === 0x1f ? gunzipSync(raw) : raw);
  if (!Array.isArray(trace.frames) || !trace.points) throw new Error(`${file} is not a pose trace`);
  return unpackTrace(trace);
}

export function writeTrace(file, trace) {
  const text = JSON.stringify(trace);
  writeFileSync(file, file.endsWith('.gz') ? gzipSync(text, { level: 9 }) : text);
}

// mode 'live': one frame at a time, as with the camera. mode 'recording': with hindsight.
// sensor: whether the phone's lean is known, as it is with the camera.
export function runTrace(trace, { mode = 'live', sensor = true } = {}) {
  const engine = new Engine({ athletes: trace.athletes, aspect: trace.aspect, longView: trace.longView, recording: mode === 'recording' });
  const jumps = [], delays = [];
  for (const f of trace.frames) {
    const r = engine.frame({ t: f.t, poses: f.poses, looks: f.looks, tilt: sensor && Number.isFinite(trace.tilt) ? trace.tilt : null, roll: sensor ? trace.roll || 0 : 0 });
    for (const j of r.jumps) { jumps.push(j); delays.push(f.t - j.landingT); }
  }
  if (mode === 'recording') { const { rate, jumps: found } = engine.analyse(); return { jumps: found, rate, delays: [], engine }; }
  return { jumps: [...jumps, ...engine.flush()], rate: 1, delays, engine };
}
