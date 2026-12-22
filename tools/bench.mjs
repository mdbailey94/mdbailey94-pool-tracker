#!/usr/bin/env node
// How well does the app measure? Runs videos, pose traces or simulated athletes through it
// and reports jumps detected, missed and false, and the height error.
//
//   node tools/bench.mjs                            simulated athletes and the recorded traces
//   node tools/bench.mjs --seeds 6 --only front     more of them; only scenes with this in the name
//   node tools/bench.mjs --from 500                 other random sessions than the usual ones
//   node tools/bench.mjs clip.mov clip.csv          a video and its reference readings
//   node tools/bench.mjs clips/                     every video or trace there with a .csv beside it
//   options for clips: --athletes 3 (default), --keep (save the pose trace next to the clip)
//
// See docs/TESTING.md for filming clips and writing down the reference.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { cpus } from 'node:os';
import { basename, join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readTrace, runTrace, unpackTrace, writeTrace } from './run-trace.mjs';
import { compare, loadReference } from './reference.mjs';
import { extractTrace } from './extract-trace.mjs';
import { scene } from '../tests/support/scene.mjs';
import { SCENARIOS, makeScene } from '../tests/support/scenarios.mjs';
import { errorStats, merge, score } from '../tests/support/score.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const flag = (name) => { const i = args.indexOf(`--${name}`); if (i >= 0) args.splice(i, 1); return i >= 0; };
const RATES = [30, 60, 120], RECORDED = ['three-athletes-30fps', 'three-athletes-60fps', 'three-athletes-120fps', 'crossing-30fps', 'walking-stunt'];

const cm = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const percent = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');
const table = (rows) => {
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  rows.forEach((r) => console.log(r.map((c, i) => (i ? String(c).padStart(w[i]) : String(c).padEnd(w[i]))).join('  ')));
};
const COLUMNS = ['jumps', 'found', 'missed', 'false', 'wrong athlete', 'to check', 'error', 'bias', 'worst', 'within 3 cm', 'in range'];
function line(s) {
  const e = errorStats(s.errors), held = s.rows.filter((r) => r.jump && r.jump.lowM <= r.real.heightM && r.real.heightM <= r.jump.highM).length;
  return [s.jumps, percent(s.detected, s.jumps), s.missed.length, s.falseJumps.length, s.wrongAthleteSilent, s.flaggedIdentity, cm(e?.meanAbs), cm(e?.mean), cm(e?.max), e ? `${(100 * e.within3).toFixed(0)}%` : '-', percent(held, s.detected)];
}
const target = (name, ok, detail) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);

// ---- simulated athletes, in parallel

function simulateOne({ name, fps, seeds, from }) {
  return merge(Array.from({ length: seeds }, (_, k) => {
    const s = scene(makeScene(name, { seed: from + k, fps })), { jumps, delays } = runTrace(s);
    return { ...score(jumps, s.truth), delays };
  }));
}

async function simulated({ seeds, only, from }) {
  const names = Object.keys(SCENARIOS).filter((n) => n.includes(only)), jobs = names.flatMap((name) => RATES.map((fps) => ({ name, fps, seeds, from })));
  const done = new Map(), queue = [...jobs];
  await Promise.all(Array.from({ length: Math.min(jobs.length, Math.max(1, cpus().length)) }, () => new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: 'bench' });
    const next = () => { const job = queue.shift(); if (job) w.postMessage(job); else w.terminate().then(ok); };
    w.on('message', ({ job, result }) => { done.set(`${job.name} ${job.fps}`, result); next(); });
    w.on('error', no);
    next();
  })));
  console.log(`Simulated athletes, live, ${seeds} sessions of each scene at each frame rate. Heights in cm.\n`);
  const rows = names.flatMap((name) => RATES.map((fps) => [name, fps, ...line(done.get(`${name} ${fps}`))]));
  table([['scene', 'fps', ...COLUMNS], ...rows]);
  const group = (g) => merge(names.filter((n) => SCENARIOS[n].group === g).flatMap((n) => RATES.map((f) => done.get(`${n} ${f}`)))), all = merge([...done.values()]), best = group('recommended');
  if (!best.jumps) return;
  const e = errorStats(best.errors), counted = all.detected + all.falseJumps.length;
  console.log('\nTargets, on simulated athletes');
  target('Recommended setup within 3 cm', e.within3 >= 0.95, `${(100 * e.within3).toFixed(1)}% of jumps, mean error ${cm(e.meanAbs)} cm`);
  target('At least 98% detected', best.detected / best.jumps >= 0.98, `${best.detected} of ${best.jumps} in the recommended setup, ${all.detected} of ${all.jumps} in every scene`);
  target('Under 1% false', all.falseJumps.length / counted < 0.01, `${all.falseJumps.length} of ${counted} counted, fakes and crossings included`);
  target('Never the wrong athlete without saying so', all.wrongAthleteSilent === 0, `${all.wrongAthleteSilent}`);
}

if (!isMainThread) {
  if (workerData === 'bench') parentPort.on('message', (job) => parentPort.postMessage({ job, result: simulateOne(job) }));
} else if (args[0] && !args[0].startsWith('--')) {
  const athletes = Number(option('athletes', 3)), keep = flag('keep');
  try { await clips(args, { athletes, keep }); } catch (e) { console.error(e.message); process.exitCode = 1; }
} else {
  await simulated({ seeds: Number(option('seeds', 3)), only: option('only', ''), from: Number(option('from', 1)) });
  recorded();
}

// ---- traces of the real pose model kept with the tests

function recorded() {
  console.log('\nRecorded traces: output of the real pose model for clips with known heights\n');
  table([['trace', 'mode', ...COLUMNS], ...RECORDED.flatMap((name) => {
    const t = readTrace(new URL(`../tests/fixtures/${name}.trace.json.gz`, import.meta.url));
    return ['live', 'recording'].map((mode) => [name, mode, ...line(score(runTrace(t, { mode }).jumps, t.truth || []))]);
  })]);
}

// ---- real clips with a reference

async function clips(paths, { athletes, keep }) {
  const isClip = (f) => /\.(mov|mp4|m4v|webm|trace\.json(\.gz)?)$/i.test(f), stem = (f) => f.replace(/\.(trace\.json(\.gz)?|\w+)$/i, '');
  let sets = [];
  if (statSync(paths[0]).isDirectory()) {
    const files = readdirSync(paths[0]).filter(isClip).map((f) => join(paths[0], f));
    const byStem = new Map(files.map((f) => [stem(f), f])); // a trace stands in for its video
    files.filter((f) => /\.trace\.json/.test(f)).forEach((f) => byStem.set(stem(f), f));
    sets = [...byStem].filter(([s]) => existsSync(`${s}.csv`)).map(([s, f]) => [f, `${s}.csv`]);
    if (!sets.length) throw new Error(`No clip in ${paths[0]} has a .csv with the same name`);
  } else sets = [[paths[0], paths[1] ?? (existsSync(`${stem(paths[0])}.csv`) ? `${stem(paths[0])}.csv` : null)]];

  const results = [];
  for (const [file, csv] of sets) {
    console.log(`\n${basename(file)}`);
    const reference = csv ? loadReference(csv) : [];
    let trace;
    if (/\.trace\.json/.test(file)) trace = readTrace(file);
    else {
      const packed = await extractTrace(file, { athletes, onProgress: (t, d) => process.stderr.write(`\r  reading ${t.toFixed(1)} of ${d.toFixed(1)} s `) });
      process.stderr.write('\r\x1b[K');
      const to = `${stem(file)}.trace.json.gz`;
      if (keep) { writeTrace(to, packed); console.log(`  pose trace saved: ${to}`); }
      trace = unpackTrace(packed);
    }
    const whole = runTrace(trace, { mode: 'recording' }), slow = whole.rate || 1, filmed = Math.round(trace.fps * slow);
    console.log(`  ${trace.frames.length} frames at ${trace.fps} a second${slow > 1 ? `, slowed ${slow} times: filmed at ${filmed}` : ''}`);
    report('as a video', whole.jumps, reference, results, true);
    // What the live camera would have made of the same jumps, at this and lower frame rates.
    for (const fps of [filmed, 60, 30].filter((f, i, a) => f <= filmed && a.indexOf(f) === i)) {
      const step = Math.max(1, Math.round(filmed / fps));
      const live = { ...trace, frames: trace.frames.filter((_, i) => i % step === 0).map((f) => ({ ...f, t: f.t / slow })) };
      report(`live at ${Math.round(filmed / step)} fps`, runTrace(live).jumps, reference, results, false);
    }
  }
  if (sets.length > 1 || results.length) overall(results);
}

function report(how, jumps, reference, results, detail) {
  if (!reference.length) {
    console.log(`  ${how}: ${jumps.map((j) => `athlete ${j.athlete + 1} ${cm(100 * j.heightM)} (${j.confidence})`).join(', ') || 'no jumps'}`);
    return;
  }
  for (const c of compare(jumps, reference)) {
    results.push({ how, ...c });
    const e = errorStats(c.errors);
    console.log(`  ${how}, against ${c.method}: ${c.found} of ${c.wanted} found, ${c.missed} missed, ${c.extra} false${e ? `; mean error ${cm(e.meanAbs)} cm, bias ${cm(e.mean)}, worst ${cm(e.max)}` : ''}`);
    if (!detail) continue;
    table([['    athlete', 'jump', 'app', 'range', 'confidence', c.method, ...(c.allowance ? ['less allowance'] : []), 'error'], ...c.pairs.map((p, k) => [
      `    ${p.athlete + 1}`, p.real?.jump ?? `+${k}`, p.jump ? cm(100 * p.jump.heightM) : 'missed', p.jump ? `${cm(100 * p.jump.lowM)} to ${cm(100 * p.jump.highM)}` : '', p.jump ? `${p.jump.confidence}${p.jump.flags.length ? ` (${p.jump.flags.map((f) => f.code).join(', ')})` : ''}` : '',
      p.real ? `${cm(100 * p.real.readM)} ±${cm(100 * p.real.spreadM)}` : 'false', ...(c.allowance ? [p.real ? cm(100 * p.real.heightM) : ''] : []), p.real && p.jump ? cm(100 * (p.jump.heightM - p.real.heightM)) : ''])]);
    if (c.method === 'vertec' && e) console.log(`    The Vertec read ${cm(100 * c.allowance - e.mean)} cm higher than the app on average (sd ${cm(e.sd)}). ${cm(100 * c.allowance, 0)} cm of that is allowed for as the rise onto the toes and the stretch.`);
  }
}

function overall(results) {
  console.log('\nAll clips');
  for (const how of new Set(results.map((r) => r.how))) for (const method of new Set(results.map((r) => r.method))) {
    const mine = results.filter((r) => r.how === how && r.method === method), sum = (k) => mine.reduce((n, r) => n + r[k], 0);
    if (!mine.length) continue;
    const e = errorStats(mine.flatMap((r) => r.errors)), wanted = sum('wanted'), found = sum('found'), extra = sum('extra');
    console.log(`${how}, against ${method}: ${percent(found, wanted)} of ${wanted} found, ${percent(extra, found + extra)} false${e ? `, ${(100 * e.within3).toFixed(0)}% within 3 cm, mean error ${cm(e.meanAbs)} cm, bias ${cm(e.mean)}` : ''}`);
  }
  const n = Math.max(...results.map((r) => r.wanted));
  if (n < 150) console.log('\nTo show 98% detection takes about 150 jumps without a miss; fewer give an indication.');
}
