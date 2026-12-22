import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { Engine } from '../src/engine.js';
import { packTrace, readTrace, runTrace, unpackTrace } from '../tools/run-trace.mjs';
import { compare, parseReference } from '../tools/reference.mjs';
import { errorStats, score } from './support/score.mjs';

const load = (name) => readTrace(new URL(`./fixtures/${name}.trace.json.gz`, import.meta.url));

for (const name of ['three-athletes-30fps', 'three-athletes-60fps', 'three-athletes-120fps', 'crossing-30fps']) {
  test(`real pose model output: ${name}`, () => {
    const t = load(name);
    for (const mode of ['live', 'recording']) for (const sensor of [true, false]) {
      const r = score(runTrace(t, { mode, sensor }).jumps, t.truth), e = errorStats(r.errors);
      assert.equal(r.detected, t.truth.length, `${mode}: ${r.detected} of ${t.truth.length}`);
      assert.equal(r.falseJumps.length, 0);
      assert.equal(r.wrongAthleteSilent, 0);
      assert.ok(e.max < 3, `${mode}: worst error ${e.max.toFixed(1)} cm`);
    }
  });
}

test('real pose model output: walking and a drop from a ledge give no jumps', () => {
  for (const mode of ['live', 'recording']) assert.equal(runTrace(load('walking-stunt'), { mode }).jumps.length, 0);
});

test('a slow-motion recording gives the same heights as real time', () => {
  const t = load('three-athletes-120fps'), slow = { ...t, frames: t.frames.map((f) => ({ ...f, t: f.t * 4 })) };
  const a = runTrace(t, { mode: 'recording' }), b = runTrace(slow, { mode: 'recording' });
  assert.deepEqual([a.rate, b.rate], [1, 4]);
  a.jumps.forEach((j, i) => assert.ok(Math.abs(j.heightM - b.jumps[i].heightM) < 1e-6));
});

test('one athlete losing sight or landing never holds up the others', () => {
  // Athlete 2 vanishes for the whole of athlete 1's and 3's first jumps.
  const t = load('three-athletes-30fps'), gone = { ...t, frames: t.frames.map((f) => ({ ...f, poses: f.poses.filter((P) => f.t < 1.2 || f.t > 6 || Math.abs(P[23].x - 0.5) > 0.12) })) };
  const r = score(runTrace(gone).jumps, t.truth.filter((j) => j.athlete !== 1 || j.takeoffT > 6.5));
  assert.equal(r.missed.length, 0, JSON.stringify(r.missed));
});

test('picked up mid-session (phone turned): athletes are numbered again once all are in view', () => {
  const t = load('three-athletes-30fps'), engine = new Engine({ athletes: 3, aspect: t.aspect, lockWhenSeen: true });
  for (const f of t.frames.slice(0, 40)) engine.frame({ t: f.t, poses: f.poses, tilt: 0 });
  assert.ok(engine.locked);
});

test('traces hold joints only: no face points, no names', () => {
  const dir = new URL('./fixtures/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.includes('.trace.'))) {
    const t = readTrace(new URL(f, dir));
    assert.deepEqual(t.points.filter((i) => i < 11), [7, 8], f); // ears, for the height of the head
    assert.deepEqual(Object.keys(t).sort().filter((k) => !['about', 'aspect', 'athletes', 'fps', 'frames', 'points', 'tilt', 'truth', 'version'].includes(k)), []);
  }
  const t = load('walking-stunt'), again = unpackTrace(JSON.parse(JSON.stringify(packTrace({ aspect: 1, athletes: 1, frames: t.frames.slice(0, 3) }))));
  assert.deepEqual(again.frames[0].poses[0][25], t.frames[0].poses[0][25]);
});

test('reference files: Vertec, mat and frame counts become comparable heights', () => {
  const rows = parseReference('athlete,jump,method,value,unit,reach,fps,time\n1,1,vertec,298,cm,241,,\n2,,mat,15.1,in,,,\n3,,mat,560,ms,,,\n1,2,frames,68,,,120,4.2\n');
  const cm = rows.map((r) => Math.round(r.heightM * 1000) / 10);
  assert.deepEqual(cm, [57, 38.4, 38.4, 39.4]);
  assert.deepEqual(rows.map((r) => [r.athlete, r.jump]), [[0, 1], [1, 1], [2, 1], [0, 2]]);
  assert.ok(rows[3].spreadM > 0.005 && rows[3].spreadM < 0.015); // one frame either way
  assert.equal(rows[3].takeoffT, 4.2);
  assert.throws(() => parseReference('athlete,method,value\n1,vertec,298'), /standing reach/);
  assert.throws(() => parseReference('athlete,method,value\n1,mat,900'), /900 cm/);
  assert.throws(() => parseReference('athlete,method,value\n4,mat,40'), /1, 2 or 3/);
});

test('comparison: a missed or false jump does not throw the rest out of step', () => {
  const ref = parseReference(`athlete,method,value\n${[40, 55, 42, 30].map((v) => `1,mat,${v}`).join('\n')}`);
  const jump = (cm) => ({ athlete: 0, heightM: cm / 100 });
  let [c] = compare([41, 43, 31].map(jump), ref); // the second was missed
  assert.deepEqual([c.found, c.missed, c.extra], [3, 1, 0]);
  assert.ok(c.errors.every((e) => Math.abs(e - 1) < 1e-6));
  [c] = compare([41, 15, 56, 43, 31].map(jump), ref); // a false one after the first
  assert.deepEqual([c.found, c.missed, c.extra], [4, 0, 1]);
  // A Vertec also counts the rise onto the toes: that is allowed for before comparing.
  const v = parseReference('athlete,method,value,reach\n1,vertec,290,240');
  [c] = compare([jump(42)], v);
  assert.ok(Math.abs(c.errors[0]) < 1e-6);
});

test('offline: the service worker stores every file the app loads', () => {
  const root = new URL('../', import.meta.url), sw = readFileSync(new URL('sw.js', root), 'utf8');
  const { ASSETS, VENDOR_FILES } = new Function('self', 'caches', `${sw}\nreturn { ASSETS, VENDOR_FILES };`)({ addEventListener() {}, registration: { scope: 'http://x/' } }, {});
  for (const f of [...ASSETS, ...VENDOR_FILES]) assert.ok(f === './' || existsSync(new URL(f, root)), `${f} is listed but does not exist`);
  const listed = new Set(ASSETS);
  for (const dir of ['src/', 'src/ui/', 'vendor/fonts/']) for (const f of readdirSync(new URL(dir, root))) if (/\.(js|woff2)$/.test(f)) assert.ok(listed.has(dir + f), `${dir}${f} would be missing offline`);
  const html = readFileSync(new URL('index.html', root), 'utf8');
  for (const [, f] of html.matchAll(/(?:href|src)="([^"]+)"/g)) assert.ok(listed.has(f), `${f} would be missing offline`);
  // The stamp that publishing puts in (.github/workflows/ci.yml) needs this exact text.
  assert.ok(sw.includes("const BUILD = 'dev';"));
});

test('nothing that could show or name an athlete is committed', (t) => {
  const git = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
  if (git.status !== 0) { t.skip('not a git checkout'); return; }
  const allowed = new Set(['icon-180.png', 'icon-192.png', 'icon-512.png', 'tests/fixtures/blank-30fps.webm']);
  assert.deepEqual(git.stdout.split('\n').filter((f) => /\.(mov|mp4|m4v|webm|avi|3gp|gif|jpe?g|png|heic|webp|csv|numbers|xlsx?)$/i.test(f) && !allowed.has(f)), []);
});
