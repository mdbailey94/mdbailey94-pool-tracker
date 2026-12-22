// Reference readings (Vertec, jump mat, frame count) and how they compare with the app.
// The file is a small table that can be kept in any spreadsheet and saved as CSV:
//
//   athlete,jump,method,value,unit,reach,fps,time
//   1,1,vertec,298,cm,241,,
//   1,1,frames,68,,,120,
//   2,1,mat,38.4,cm,,,
//
// athlete: 1 to 3, left to right in the picture when the clip starts. jump: 1 for their
// first. method: vertec (value = height touched, reach = standing reach), mat (value =
// height, or air time with unit ms), frames (value = frames in the air, fps = frames a
// second the clip was filmed at), known. unit: cm (default), in or ms. time: takeoff in
// seconds into the clip, if known; it helps when jumps were missed.

import { readFileSync } from 'node:fs';

const G = 9.80665;
const METHODS = ['vertec', 'mat', 'frames', 'known'];

// A Vertec counts everything from standing flat to the highest touch: the rise onto the
// toes before takeoff, and any extra stretch of the arm and shoulder. Flight time counts
// from the toes leaving the floor. The gap is usually 5 to 12 cm. This is an assumption, not
// a measurement: the report also gives the gap that was actually found.
export const VERTEC_ALLOWANCE = 0.08; // m

export function parseReference(text) {
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, '')));
  if (!rows.length) return [];
  const head = rows.shift().map((h) => h.toLowerCase());
  for (const need of ['athlete', 'method', 'value']) if (!head.includes(need)) throw new Error(`The reference file has no "${need}" column`);
  const counts = new Map();
  return rows.map((cells, k) => {
    const r = Object.fromEntries(head.map((h, i) => [h, cells[i] ?? '']));
    const fail = (why) => { throw new Error(`Reference row ${k + 1}: ${why}`); };
    const method = r.method.toLowerCase(), value = Number(r.value), athlete = Number(r.athlete), scale = r.unit?.toLowerCase() === 'in' ? 0.0254 : 0.01;
    if (!METHODS.includes(method)) fail(`method "${r.method}" is not one of ${METHODS.join(', ')}`);
    if (!(value > 0)) fail('value is not a number');
    if (![1, 2, 3].includes(athlete)) fail('athlete must be 1, 2 or 3');
    let heightM = value * scale, spreadM = 0.01;
    if (method === 'vertec') {
      const reach = Number(r.reach) * scale;
      if (!(reach > 0)) fail('a vertec row needs the standing reach');
      heightM -= reach;
      spreadM = 0.013; // half-inch vanes
    } else if (method === 'frames') {
      const fps = Number(r.fps);
      if (!(fps > 0)) fail('a frames row needs fps');
      const T = value / fps;
      heightM = (G * T * T) / 8;
      spreadM = (G * (T + 1 / fps) ** 2) / 8 - heightM; // one frame either way
    } else if (r.unit?.toLowerCase() === 'ms') heightM = (G * (value / 1000) ** 2) / 8;
    if (!(heightM > 0.02 && heightM < 1.5)) fail(`that makes a jump of ${(100 * heightM).toFixed(0)} cm: check the value, unit and reach`);
    const key = `${athlete} ${method}`, nth = r.jump ? Number(r.jump) : (counts.get(key) || 0) + 1;
    counts.set(key, nth);
    return { athlete: athlete - 1, jump: nth, method, heightM, spreadM, takeoffT: r.time ? Number(r.time) : undefined };
  });
}
export const loadReference = (file) => parseReference(readFileSync(file, 'utf8'));

// Lines the app's jumps up with the reference for one athlete: in order, allowing for
// jumps on either side with no partner. Returns [{ real, jump }]; either may be null.
const LONE = 0.12; // m of disagreement at which two readings are taken for different jumps
export function lineUp(real, jumps) {
  const timed = real.length && real.every((r) => Number.isFinite(r.takeoffT));
  const cost = (r, j) => (timed ? (Math.abs(r.takeoffT - j.takeoffT) < 0.6 ? Math.abs(r.takeoffT - j.takeoffT) / 10 : 9) : Math.abs(r.heightM - j.heightM));
  const n = real.length, m = jumps.length, D = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (__, k) => (i ? (k ? 0 : i * LONE) : k * LONE)));
  for (let i = 1; i <= n; i++) for (let k = 1; k <= m; k++) D[i][k] = Math.min(D[i - 1][k - 1] + cost(real[i - 1], jumps[k - 1]), D[i - 1][k] + LONE, D[i][k - 1] + LONE);
  const pairs = [];
  let i = n, k = m;
  while (i || k) {
    if (i && k && D[i][k] === D[i - 1][k - 1] + cost(real[i - 1], jumps[k - 1])) pairs.unshift({ real: real[--i], jump: jumps[--k] });
    else if (i && D[i][k] === D[i - 1][k] + LONE) pairs.unshift({ real: real[--i], jump: null });
    else pairs.unshift({ real: null, jump: jumps[--k] });
  }
  return pairs;
}

// jumps: from the app. Returns one comparison per method used.
export function compare(jumps, reference) {
  return METHODS.filter((m) => reference.some((r) => r.method === m)).map((method) => {
    const allowance = method === 'vertec' ? VERTEC_ALLOWANCE : 0;
    const pairs = [0, 1, 2].flatMap((a) => lineUp(
      reference.filter((r) => r.method === method && r.athlete === a).sort((x, y) => x.jump - y.jump).map((r) => ({ ...r, readM: r.heightM, heightM: r.heightM - allowance })),
      jumps.filter((j) => j.athlete === a),
    ).map((p) => ({ athlete: a, ...p })));
    const both = pairs.filter((p) => p.real && p.jump);
    return { method, allowance, pairs, found: both.length, missed: pairs.filter((p) => !p.jump).length, extra: pairs.filter((p) => !p.real).length, wanted: pairs.filter((p) => p.real).length, errors: both.map((p) => 100 * (p.jump.heightM - p.real.heightM)) };
  });
}
