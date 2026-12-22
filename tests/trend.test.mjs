import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEADY, evened, trend } from '../src/trend.js';

const sessions = (...averages) => averages.map((average) => ({ average }));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test('trend: the direction of the latest sessions, and one odd day makes none', () => {
  assert.equal(trend(sessions()), null);
  assert.equal(trend(sessions(0.4)), null);
  const two = trend(sessions(0.4, 0.43));
  assert.deepEqual([two.over, two.way, two.since], [2, 1, null]);
  near(two.change, 0.03);
  const down = trend(sessions(0.41, 0.4, 0.4, 0.39, 0.37, 0.36, 0.35));
  assert.deepEqual([down.over, down.way], [7, -1]);
  assert.equal(trend(sessions(0.4, 0.4, 0.4, 0.5, 0.4, 0.4, 0.4)).way, 0);
  assert.equal(trend(sessions(0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.5)).way, 0);
});

test('trend: a change smaller than the measuring can tell is steady', () => {
  assert.equal(trend(sessions(0.4, 0.4 + STEADY * 0.9)).way, 0);
  assert.equal(trend(sessions(0.4, 0.4 - STEADY * 0.9)).way, 0);
  assert.equal(trend(sessions(0.4, 0.4 + STEADY * 1.1)).way, 1);
});

test('trend: slow progress shows, over the latest sessions and since the first', () => {
  const slow = Array.from({ length: 30 }, (_, i) => 0.35 + i * 0.002), t = trend(sessions(...slow));
  assert.deepEqual([t.over, t.way, t.since.way], [12, 1, 1]);
  near(t.change, 0.022);
  near(t.since.change, 0.054);
  assert.equal(trend(sessions(...slow.slice(0, 12))).since, null);
});

test('evened: keeps a steady climb and flattens single days', () => {
  const flat = evened(sessions(0.4, 0.4, 0.5, 0.4, 0.4));
  near(flat[2], 0.42);
  near(flat[0], (0.4 + 0.4 + 0.5) / 3);
  assert.equal(evened(sessions()).length, 0);
});
