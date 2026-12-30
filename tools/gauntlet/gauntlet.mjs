#!/usr/bin/env node
// The gauntlet: simulated athletes filmed from all round, at several camera heights and frame
// rates, measured by the app and by other methods, and scored against the true heights.
//
//   node tools/gauntlet/gauntlet.mjs [--seeds 2] [--from 1] [--fps 60] [--json out.json]
//   node tools/gauntlet/gauntlet.mjs --read a.json b.json     put saved parts together
//
// Real clips are scored by real.mjs.

import { cpus } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { JumpWatcher } from '../../src/jump.js';
import { focalLength, levelPose } from '../../src/level.js';
import { legSample } from '../../src/pose.js';
import { scene } from '../../tests/support/scene.mjs';
import { SCENARIOS, makeScene } from '../../tests/support/scenarios.mjs';
import { errorStats, merge, score } from '../../tests/support/score.mjs';
import { runTrace } from '../run-trace.mjs';
import { METHODS } from './methods.mjs';

export const YAWS = [0, 45, 90, 135, 180]; // 0 faces the camera, 90 is side-on, 180 is from behind
export const CAMERAS = {
  floor: { height: 0.12, tilt: 14, vfov: 45 }, table: { height: 0.75, tilt: 3, vfov: 45 },
  tripod: { height: 1.4, tilt: -8, vfov: 45 }, overhead: { height: 2.6, tilt: -24, vfov: 50 },
};
const FPS = [30, 60, 120], FAKES = Object.keys(SCENARIOS).filter((n) => SCENARIOS[n].group === 'fakes');
const NONE = { footL: NaN, footR: NaN, hipY: NaN, bodyLen: NaN, visible: false };

function byLowest(s, P) {
  const foot = (heel, toe) => ({ y: Math.max(P[heel].y, P[toe].y), seen: Math.min(P[heel].visibility, P[toe].visibility) });
  const l = foot(29, 31), r = foot(30, 32), best = l.seen >= r.seen ? l : r; // a leg that is lost takes the other's place, as in legSample
  return { ...s, footL: (l.seen >= 0.15 ? l : best).y, footR: (r.seen >= 0.15 ? r : best).y };
}

function liveJumps(samples, options) {
  const w = new JumpWatcher(options), out = samples.map((s) => w.push(s).jump);
  return [...out, w.flush()].filter(Boolean);
}

// Every method over one trace. Who is who is always worked out by the app's own tracker.
export function runAll(trace, { sensor = true } = {}) {
  const out = { 'app, live': runTrace(trace, { sensor }).jumps };
  const whole = runTrace(trace, { mode: 'recording', sensor });
  out['app, with hindsight'] = whole.jumps;
  const { engine } = whole, focal = focalLength(engine.aspect, engine.longView);
  const levelled = (raw) => levelPose(raw, { aspect: engine.aspect, tilt: engine.tilt, roll: engine.roll, focal });
  const lanes = engine.slots.map((s) => s.rec.map(({ raw, t }) => ({ ...(raw ? legSample(levelled(raw), 1, raw) : NONE), t })));
  // As the app did it before: timed by the heel or the toes, whichever is lower in the picture.
  const lowest = lanes.map((l, i) => l.map((s, k) => (s.visible ? byLowest(s, levelled(engine.slots[i].rec[k].raw)) : s)));
  const give = (byLane) => byLane.flatMap((js, athlete) => js.map((j) => ({ ...j, athlete, flags: j.flags || [] }))).filter((j) => j.heightM >= 0.1);
  // And timed by the toes, before it knew how real feet leave the floor (src/contact.js).
  out['app, live, no foot curve'] = give(lanes.map((l) => liveJumps(l, { curve: false })));
  out['app, live, heel or toe'] = give(lowest.map((l) => liveJumps(l, { curve: false })));
  out['whole curve, heel or toe'] = give(lowest.map(METHODS['whole curve']));
  for (const [name, f] of Object.entries(METHODS)) out[name] = lanes.flatMap((l, athlete) => f(l).map((j) => ({ ...j, athlete, flags: [] }))).filter((j) => j.heightM >= 0.1);
  return out;
}

function sceneFor({ yaw, camera, fps, seed, fake }) {
  if (fake) return scene({ ...makeScene(fake, { seed, fps }), camera: CAMERAS[camera] });
  const s = makeScene('front, one after another', { seed: seed * 17 + yaw, fps });
  s.athletes.forEach((a) => { a.yaw = yaw; if (camera === 'overhead') a.z += 1; });
  return scene({ ...s, camera: CAMERAS[camera] });
}

if (!isMainThread && workerData === 'gauntlet') {
  parentPort.on('message', (job) => {
    const s = sceneFor(job), all = runAll(s);
    parentPort.postMessage({ job, scores: Object.fromEntries(Object.entries(all).map(([k, j]) => [k, score(j, s.truth)])) });
  });
}

if (isMainThread && process.argv[1]?.endsWith('gauntlet.mjs')) {
  const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
  const seeds = Number(opt('seeds', 2)), from = Number(opt('from', 1)), jobs = [], rates = opt('fps') ? [Number(opt('fps'))] : FPS;
  const parts = args[0] === '--read' ? args.slice(1) : null;
  if (!parts) for (let k = 0; k < seeds; k++) for (const fps of rates) for (const camera of Object.keys(CAMERAS)) {
    for (const yaw of YAWS) jobs.push({ yaw, camera, fps, seed: from + k });
    for (const fake of FAKES) jobs.push({ fake, camera, fps, seed: from + k });
  }
  const done = parts ? parts.flatMap((f) => JSON.parse(readFileSync(f))) : [], queue = [...jobs];
  if (!parts) await Promise.all(Array.from({ length: Math.max(1, cpus().length) }, () => new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: 'gauntlet' });
    const next = () => { const j = queue.shift(); if (j) w.postMessage(j); else w.terminate().then(ok); };
    w.on('message', (m) => { done.push(m); next(); }); w.on('error', no); next();
  })));
  const names = Object.keys(done[0].scores);
  const pick = (name, f) => merge(done.filter((d) => f(d.job)).map((d) => d.scores[name]));
  const row = (label, s) => { const e = errorStats(s.errors); return { '': label, jumps: s.jumps, 'found %': +(100 * s.detected / Math.max(1, s.jumps)).toFixed(1), false: s.falseJumps.length, 'mean error cm': +(e?.meanAbs ?? NaN).toFixed(2), 'bias cm': +(e?.mean ?? NaN).toFixed(2), 'p95 cm': +(e?.p95 ?? NaN).toFixed(2), 'within 3 cm %': +(100 * (e?.within3 ?? NaN)).toFixed(1) }; };
  console.log('Every angle, camera height and frame rate, fakes included');
  console.table(names.map((n) => row(n, pick(n, () => true))));
  for (const [title, key, values] of [['Body angle', 'yaw', YAWS], ['Camera', 'camera', Object.keys(CAMERAS)], ['Frames a second', 'fps', FPS]]) {
    console.log(`\n${title}: mean error in cm / found % / false`);
    console.table(Object.fromEntries(names.map((n) => [n, Object.fromEntries(values.filter((v) => done.some((d) => d.job[key] === v)).map((v) => { const s = pick(n, (j) => j[key] === v), e = errorStats(s.errors); return [v, `${e ? e.meanAbs.toFixed(2) : '-'} / ${(100 * s.detected / Math.max(1, s.jumps)).toFixed(0)} / ${s.falseJumps.length}`]; }))])));
  }
  if (opt('json')) writeFileSync(opt('json'), JSON.stringify(done.map(({ job, scores }) => ({ job, scores: Object.fromEntries(Object.entries(scores).map(([k, { rows, ...s }]) => [k, { ...s, rows: [] }])) }))));
}
