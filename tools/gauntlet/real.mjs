#!/usr/bin/env node
// Runs every method over pose traces of real clips.
//
//   node tools/gauntlet/real.mjs traces/                    what each method found
//   node tools/gauntlet/real.mjs traces/ --truth truth.json score against flights counted by eye
//
// truth.json: { "clip name": { "flights": [[takeoff s, landing s], ...], "from": s, "to": s, "athletes": 1 } }, with every
// flight in the clip (or between from and to). Flights under 10 cm are not asked for, but one read
// 5 cm or more too high counts as over-read.
// Clips and truth files stay off the repository.

import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readTrace } from '../run-trace.mjs';
import { runAll } from './gauntlet.mjs';

const main = process.argv[1]?.endsWith('real.mjs');
const args = process.argv.slice(2), dir = args[0], opt = (k) => { const i = args.indexOf(`--${k}`); return i < 0 ? null : args[i + 1]; };
const truth = main && opt('truth') ? JSON.parse(readFileSync(opt('truth'))) : null;
const files = !main ? [] : readdirSync(dir).filter((f) => /\.trace\.json(\.gz)?$/.test(f)), tally = {}, LOW = 0.1;
const middle = (a) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
// The tracker must be told how many athletes there are, as in the app: from the truth file, or
// the number of bodies usually in view.
export function load(file, athletes) { const t = readTrace(file); return { ...t, athletes: athletes ?? Math.min(3, Math.max(1, middle(t.frames.map((f) => f.poses.length)))) }; }
const height = (T) => (9.80665 * T * T) / 8;

for (const f of files) {
  const name = basename(f).replace(/\.trace\.json(\.gz)?$/, '');
  if (truth && !truth[name]) continue;
  const all = runAll(load(join(dir, f), truth?.[name].athletes), { sensor: false });
  if (!truth) { console.log(JSON.stringify({ name, found: Object.fromEntries(Object.entries(all).map(([k, js]) => [k, js.map((j) => [+j.takeoffT.toFixed(2), +j.landingT.toFixed(2), Math.round(100 * j.heightM), j.athlete])])) })); continue; }
  const { flights, from = 0, to = Infinity } = truth[name];
  for (const [method, jumps] of Object.entries(all)) {
    const t = (tally[method] ??= { flights: 0, found: 0, false: 0, over: 0, ms: [], cm: [] });
    const left = jumps.filter((j) => j.takeoffT >= from && j.landingT <= to);
    for (const [a, b] of flights) {
      const k = left.findIndex((j) => j.takeoffT < b && a < j.landingT), wanted = height(b - a) >= LOW;
      if (wanted) t.flights++;
      if (k < 0) continue;
      const [j] = left.splice(k, 1);
      if (!wanted && j.heightM > height(b - a) + 0.05) t.over++;
      if (wanted) { t.found++; t.ms.push(1000 * (j.flightTime - (b - a))); t.cm.push(100 * (j.heightM - height(b - a))); }
    }
    t.false += left.length;
  }
}
if (main && truth) {
  const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  console.table(Object.fromEntries(Object.entries(tally).map(([k, t]) => [k, { flights: t.flights, 'found %': +(100 * t.found / t.flights).toFixed(1), false: t.false, 'over-read hops': t.over, 'air time error ms': +mean(t.ms.map(Math.abs)).toFixed(0), 'bias ms': +mean(t.ms).toFixed(0), 'height error cm': +mean(t.cm.map(Math.abs)).toFixed(1) }])));
}
