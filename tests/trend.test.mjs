import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEADY, evened, trend } from '../src/trend.js';

const sessions = (...averages) => averages.map((average) => ({ average }));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test('trend: the latest sessions against as many before them, never one lucky day against all', () => {
  assert.equal(trend(sessions()), null);
  assert.equal(trend(sessions(0.4)), null);
  const two = trend(sessions(0.4, 0.43));
  assert.deepEqual([two.over, two.way, two.since], [1, 1, null]);
  near(two.change, 0.03);
  const many = trend(sessions(0.9, 0.4, 0.4, 0.4, 0.37, 0.36, 0.35)); // the first is too long ago to matter
  assert.deepEqual([many.over, many.way], [3, -1]);
  near(many.change, -0.04);
});

test('trend: a change smaller than the measuring can tell is steady', () => {
  assert.equal(trend(sessions(0.4, 0.4 + STEADY * 0.9)).way, 0);
  assert.equal(trend(sessions(0.4, 0.4 - STEADY * 0.9)).way, 0);
  assert.equal(trend(sessions(0.4, 0.4 + STEADY * 1.1)).way, 1);
});

test('trend: slow progress shows against the first sessions, once there are enough', () => {
  const slow = Array.from({ length: 30 }, (_, i) => 0.35 + i * 0.002);
  const t = trend(sessions(...slow));
  assert.equal(t.way, 0);
  assert.equal(t.since.way, 1);
  near(t.since.change, 0.054);
  assert.equal(trend(sessions(...slow.slice(0, 8))).since, null);
});

test('evened: keeps a steady climb and flattens single days', () => {
  const flat = evened(sessions(0.4, 0.4, 0.5, 0.4, 0.4));
  near(flat[2], 0.42);
  near(flat[0], (0.4 + 0.4 + 0.5) / 3);
  assert.equal(evened(sessions()).length, 0);
});
