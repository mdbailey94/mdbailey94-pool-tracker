#!/usr/bin/env node
// Real jumps, any camera: people recorded in 3D on force plates (see mocap.py), filmed by virtual
// cameras from all round and measured by every method. The movement and the time in the air are
// real; the picture and the pose model's noise are simulated, as in the main sweep.
//
//   node tools/gauntlet/mocap.mjs susu.json.gz [--fps 30] [--half odd]
//
// The app's foot curve was tuned on people with even numbers, so --half odd is the fair test.

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { cpus } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { rng } from '../../tests/support/jump-sim.mjs';
import { CAMERAS, YAWS, runAll } from './gauntlet.mjs';

const ASPECT = 16 / 9, SEEN = [7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32], FACE = [0, 1, 2, 3, 4, 5, 6, 9, 10], RAD = Math.PI / 180;
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

export const load = (f) => JSON.parse(gunzipSync(readFileSync(f)));
export function film(trial, { yaw, camera, fps, seed = 1, noise = 0.007 }) {
  const cam = CAMERAS[camera], u = rng(seed * 7919 + yaw + fps), step = Math.max(1, Math.round(trial.fps / fps)), F = 0.5 / Math.tan((cam.vfov * RAD) / 2), ct = Math.cos(cam.tilt * RAD), st = Math.sin(cam.tilt * RAD);
  const whole = trial.points.filter((P) => SEEN.every((k) => P[k]));
  // Where they stand, and which way the feet point (in the recording Z is up).
  const cx = mean(whole.map((P) => (P[23][0] + P[24][0]) / 2)), cy = mean(whole.map((P) => (P[23][1] + P[24][1]) / 2));
  const fx = mean(whole.map((P) => P[31][0] + P[32][0] - P[29][0] - P[30][0])), fy = mean(whole.map((P) => P[31][1] + P[32][1] - P[29][1] - P[30][1]));
  const turn = -Math.PI / 2 - Math.atan2(fy, fx) + yaw * RAD, c = Math.cos(turn), s = Math.sin(turn), away = camera === 'overhead' ? 4.6 : 3.6;
  const keep = new Float64Array(66), frames = [];
  let last = -1;
  trial.points.forEach((P, k) => {
    if (k % step) return;
    const t = k / trial.fps;
    if (!SEEN.every((i) => P[i])) { frames.push({ t, poses: [], looks: [] }); return; }
    const at = P.map((p) => { if (!p) return null; const X = (p[0] - cx) * c - (p[1] - cy) * s, Z = away + (p[0] - cx) * s + (p[1] - cy) * c, dy = p[2] - cam.height, zc = Z * ct + dy * st; return [0.5 + (F * X) / zc / ASPECT, 0.5 - (F * (dy * ct - Z * st)) / zc]; });
    const ys = SEEN.map((i) => at[i][1]), sd = noise * 0.75 * (Math.max(...ys) - Math.min(...ys)), rho = Math.exp(-(t - Math.max(0, last)) / 0.06), fresh = Math.sqrt(1 - rho * rho);
    last = t;
    const pose = at.map((p, i) => {
      if (!p) return null;
      const quiet = i === 23 || i === 24 ? 0.7 : 1, n = [0, 1].map((d) => { const m = 2 * i + d; keep[m] = rho * keep[m] + fresh * u.normal(); return sd * quiet * (Math.sqrt(0.6) * keep[m] + Math.sqrt(0.4) * u.normal()); });
      return { x: p[0] + n[0] / ASPECT, y: p[1] + n[1], visibility: 0.93 };
    });
    for (let i = 0; i < 33; i++) pose[i] ??= { ...pose[FACE.includes(i) ? 7 + (i % 2) : 15 + ((i + 1) % 2)] };
    frames.push({ t, poses: [pose], looks: [null] });
  });
  return { frames, athletes: 1, aspect: ASPECT, tilt: cam.tilt, roll: 0, longView: (2 / RAD) * Math.atan(ASPECT * Math.tan((cam.vfov * RAD) / 2)) };
}

// Jumps under 13 cm are not scored: the app leaves out readings under 10 cm, so a low jump read a
// little short would count as missed. A reading made during one is not a false jump either.
const FLOOR = 0.13, middle = (j) => (j.takeoffT + j.landingT) / 2;
function tally(readings, truth) {
  const out = { jumps: 0, found: 0, false: readings.filter((r) => !truth.some((j) => Math.abs(middle(r) - middle(j)) < 0.3)).length, errors: [], push: [] };
  for (const j of truth) {
    if (j.heightM < FLOOR) continue;
    const r = readings.find((x) => Math.abs(middle(x) - middle(j)) < 0.3);
    out.jumps++;
    if (!r) continue;
    out.found++; out.errors.push(100 * (r.heightM - j.heightM));
    if (j.pushM) out.push.push(100 * (r.heightM - j.pushM));
  }
  return out;
}
const sum = (d) => ({ jumps: mean(d.map((x) => x.jumps)) * d.length, found: mean(d.map((x) => x.found)) * d.length, false: mean(d.map((x) => x.false)) * d.length, errors: d.flatMap((x) => x.errors), push: d.flatMap((x) => x.push) });
const signed = (e) => (e.length ? `${mean(e) < 0 ? '-' : '+'}${Math.abs(mean(e)).toFixed(1)}` : '-'), size = (e) => (e.length ? mean(e.map(Math.abs)).toFixed(1) : '-');

if (!isMainThread && workerData?.file) {
  const trials = load(workerData.file);
  parentPort.on('message', (job) => parentPort.postMessage({ job, scores: Object.fromEntries(Object.entries(runAll(film(trials[job.n], { ...job, seed: job.n + 1 }))).map(([m, js]) => [m, tally(js, trials[job.n].jumps)])) }));
} else if (isMainThread && process.argv[1]?.endsWith('mocap.mjs')) {
  const file = process.argv[2], i = process.argv.indexOf('--fps'), rates = i < 0 ? [30, 90] : [Number(process.argv[i + 1])], half = process.argv.includes('--half'), all = load(file), done = [];
  const trials = all.filter((t) => !half || Number(t.name.match(/\d+/)[0]) % 2);
  const queue = all.flatMap((t, n) => (!trials.includes(t) ? [] : rates.flatMap((fps) => Object.keys(CAMERAS).flatMap((camera) => YAWS.map((yaw) => ({ n, fps, camera, yaw, kind: /single/i.test(t.name) ? 'one at a time' : 'one after another' }))))));
  console.log(`${trials.length} trials, ${trials.reduce((s, t) => s + t.jumps.filter((j) => j.heightM >= FLOOR).length, 0)} jumps of 13 cm or more, each filmed ${queue.length / trials.length} ways`);
  await Promise.all(Array.from({ length: cpus().length }, () => new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { file } }), next = () => { const j = queue.shift(); if (j) w.postMessage(j); else w.terminate().then(ok); };
    w.on('message', (m) => { done.push(m); next(); }); w.on('error', no); next();
  })));
  const names = Object.keys(done[0].scores);
  const line = (n, f) => { const d = done.filter((x) => f(x.job)).map((x) => x.scores[n]); if (!d.length) return '-'; const s = sum(d); return `${size(s.errors)} (${signed(s.errors)}) / ${(100 * s.found / Math.max(1, s.jumps)).toFixed(0)}% / ${s.false}`; };
  for (const [title, key, values] of [['Kind of trial', 'kind', ['one at a time', 'one after another']], ['Body angle', 'yaw', YAWS], ['Camera', 'camera', Object.keys(CAMERAS)], ['Frames a second', 'fps', rates]]) {
    console.log(`\n${title}${key === 'kind' ? '' : ', one at a time'}: error in cm against time in the air (signed) / found / false`);
    console.table(Object.fromEntries(names.map((n) => [n, Object.fromEntries(values.map((v) => [v, line(n, (j) => j[key] === v && (key === 'kind' || j.kind === 'one at a time'))]))])));
  }
  const push = trials.flatMap((t) => t.jumps).filter((j) => j.pushM && j.heightM >= FLOOR).map((j) => 100 * (j.pushM - j.heightM));
  console.log(`\n${push.length} jumps also have a height from the push-off force: ${signed(push)} cm on average against time in the air, ${size(push)} cm apart`);
}
