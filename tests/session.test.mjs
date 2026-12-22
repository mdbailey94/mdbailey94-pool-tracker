import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session, needsCheck, shownHeight, summary } from '../src/session.js';

const disk = new Map();
globalThis.localStorage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => { if (globalThis.full) throw new Error('quota'); disk.set(k, String(v)); } };
const store = await import('../src/store.js');

const jump = (id, athlete, heightM, more = {}) => ({ id, athlete, heightM, flightTime: Math.sqrt((8 * heightM) / 9.80665), confidence: 'high', flags: [], ...more });
const make = () => new Session({ id: 's1', startedAt: '2026-03-01T10:00:00.000Z', athletes: 3, jumps: [jump('a', 0, 0.4), jump('b', 1, 0.5), jump('c', 0, 0.44)] });

test('session: rename, move, delete, keep, and undo of each, latest first', () => {
  const s = make();
  assert.equal(s.rename(0, '  Test   A '), 'Renamed to Test A');
  assert.equal(s.rename(0, 'Test A'), null); // no change, nothing to undo
  assert.equal(s.move('b', 2), 'Moved to Athlete 3');
  assert.equal(s.move('b', 2), null);
  assert.equal(s.remove('c'), 'Jump deleted');
  assert.equal(s.keep('a'), 'Marked as correct');
  assert.deepEqual([s.of(0).length, s.of(1).length, s.of(2).length, s.find('a').checked, s.find('b').checked], [1, 0, 1, true, true]);
  assert.equal(s.undo(), 'Marked as correct');
  assert.equal(s.find('a').checked, undefined);
  assert.equal(s.undo(), 'Jump deleted');
  assert.deepEqual(s.of(0).map((j) => j.id), ['a', 'c']); // back in its place
  s.undo();
  assert.equal(s.find('b').athlete, 1);
  s.undo();
  assert.equal(s.name(0), 'Athlete 1');
  assert.equal(s.undo(), null);
});

test('session: undo keeps jumps counted after the change', () => {
  const s = make();
  s.remove('a');
  s.add(jump('d', 1, 0.52));
  s.undo();
  assert.deepEqual(s.jumps.map((j) => j.id), ['a', 'b', 'c', 'd']);
});

test('summary: a jump that needs checking is left out of best and average until it is checked', () => {
  const good = [jump('a', 0, 0.4), jump('b', 0, 0.42)], odd = jump('c', 0, 0.9, { confidence: 'low' });
  assert.ok(needsCheck(odd) && !needsCheck(good[0]) && needsCheck(jump('x', 0, 0.4, { flags: ['identity'], confidence: 'medium' })));
  let r = summary([...good, odd]);
  assert.equal(r.n, 3);
  assert.equal(r.best.id, 'b');
  assert.ok(Math.abs(r.average - 0.41) < 1e-9);
  r = summary([...good, { ...odd, checked: true }]);
  assert.equal(r.best.id, 'c');
  assert.equal(summary([odd]).best.id, 'c'); // nothing better: shown, and marked in the app
  assert.deepEqual(summary([]), { n: 0, best: null, average: NaN });
});

test('record: what is kept of a measured jump', () => {
  const r = Session.record({ athlete: 1, heightM: 0.412345, lowM: 0.39, highM: 0.43, flightTime: 0.58, flightHeightM: 0.42, headRiseM: NaN, pushOffM: 0.07, confidence: 'medium', flags: [{ code: 'moved', text: 'x' }] }, { at: 5, offsetM: 0.05 });
  assert.equal(r.heightM, 0.4123);
  assert.deepEqual(r.flags, ['moved']);
  assert.ok(Math.abs(shownHeight(r) - 0.4623) < 1e-9);
  assert.ok(!('headRiseM' in JSON.parse(JSON.stringify(r))));
});

test('store: a session survives saving and loading', () => {
  disk.clear();
  const s = make();
  s.rename(1, 'Test B');
  assert.equal(store.saveSession(s.toRecord()), true);
  const [back] = store.loadSessions();
  assert.equal(back.names[1], 'Test B');
  assert.deepEqual(new Session(back).jumps.map((j) => [j.id, j.athlete, j.heightM]), s.jumps.map((j) => [j.id, j.athlete, j.heightM]));
  store.deleteSession('s1');
  assert.deepEqual(store.loadSessions(), []);
  globalThis.full = true;
  assert.equal(store.saveSession(s.toRecord()), false); // the app says so instead of losing it silently
  globalThis.full = false;
});

test('store: sessions saved by earlier versions stay readable', () => {
  // As written by the version before this one, and by the first one (no athlete at all).
  disk.set('jump-height-sessions', JSON.stringify([
    { id: 'old-3', startedAt: '2026-02-01T09:00:00.000Z', athletes: 3, jumps: [
      { at: 1, athlete: 2, heightM: 0.41, lowM: 0.39, highM: 0.43, flightTime: 0.578, flightHeightM: 0.41, confidence: 'high', notes: ['a note'], offsetM: 0.05 }] },
    { id: 'old-1', startedAt: '2025-11-01T09:00:00.000Z', jumps: [{ heightM: 0.3, flightTime: 0.495, confidence: 'medium' }] },
    { id: 'broken', startedAt: 'nonsense', jumps: [] }, null, { id: 5 }, { id: 'odd', startedAt: '2025-01-01T00:00:00Z', jumps: [{ heightM: 'x' }] },
  ]));
  const [a, b, ...rest] = store.loadSessions();
  assert.equal(rest.length, 0);
  assert.equal(new Session(a).of(2).length, 1);
  assert.ok(Math.abs(shownHeight(a.jumps[0]) - 0.46) < 1e-9); // read as it was shown then
  assert.equal(b.jumps[0].athlete, 0);
  assert.equal(b.jumps[0].id, 'old-1-0');
  // Changing an old session and saving it keeps the others.
  const s = new Session(b);
  s.rename(0, 'Test C');
  store.saveSession(s.toRecord());
  assert.deepEqual(store.loadSessions().map((x) => x.id), ['old-3', 'old-1']);
});

test('history: named athletes across sessions, whatever lane they stood in', () => {
  const s = (id, day, names, jumps) => ({ id, startedAt: `2026-03-0${day}T10:00:00.000Z`, athletes: 3, names, jumps });
  const people = store.athleteHistory([
    s('2', 2, ['test b', 'Test A'], [jump('1', 0, 0.5), jump('2', 1, 0.44)]),
    s('1', 1, ['Test A', 'Test B', ''], [jump('3', 0, 0.4), jump('4', 0, 0.42), jump('5', 1, 0.48), jump('6', 2, 0.6)]),
  ]);
  assert.deepEqual(people.map((p) => p.key), ['test a', 'test b']);
  const [a] = people;
  assert.deepEqual([a.n, a.best, a.sessions.map((x) => x.id)], [3, 0.44, ['1', '2']]);
  assert.ok(Math.abs(a.average - 0.42) < 1e-9);
  assert.ok(Math.abs(a.sessions[0].average - 0.41) < 1e-9);
});

test('CSV: one row per jump, and a name can never run as a formula', () => {
  const s = make();
  s.rename(0, '=HYPERLINK("x"),1');
  const rows = store.toCSV([s.toRecord()]).trim().split('\n');
  assert.equal(rows.length, 4);
  assert.match(rows[0], /^session_started,jump,athlete,name,time,height_cm,height_in,/);
  assert.match(rows[1], /,"'=HYPERLINK\(""x""\),1",/);
  assert.match(rows[2], /,2,,,50\.0,19\.7,/);
  // Numbers stay numbers, below zero as well.
  const less = store.toCSV([{ ...s.toRecord(), jumps: [jump('z', 0, 0.4, { offsetM: -0.02 })] }]);
  assert.match(less, /,38\.0,15\.0,,,-2\.0,/);
});
