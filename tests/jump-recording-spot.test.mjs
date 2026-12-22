import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyseRecording } from '../src/jump.js';
import { simulate } from './support/jump-sim.mjs';
import { stand } from './support/jumps.mjs';

// A jump that lands away from the takeoff spot shifts the ground level in the picture.
// It must be read about right or not at all: never at the wrong play rate (which would
// report a quarter of the height), and never as a second, false jump.
test('recording: landing nearer or farther from the camera is read right or not reported', () => {
  for (const slow of [1, 4]) for (const forward of [-0.3, -0.15, 0.15, 0.3]) {
    let found = 0;
    for (const fps of [30, 60, 120]) for (const h of [0.25, 0.4, 0.55]) for (let seed = 1; seed <= 4; seed++) {
      const { samples, truth } = simulate({ seed: seed * 31 + fps, fps, noise: 0.008, smoothing: {}, script: [stand(1.2), { type: 'jump', height: h, forward }, stand(1)] });
      const r = analyseRecording(samples.map((s) => ({ ...s, t: s.t * slow })));
      assert.ok(r.jumps.length <= 1, `forward ${forward} ${fps} fps ${h} m seed ${seed}: ${r.jumps.length} jumps`);
      if (!r.jumps.length) continue;
      found++;
      assert.equal(r.rate, slow, `forward ${forward} ${fps} fps ${h} m seed ${seed}: read at ${r.rate}x, clip is ${slow}x`);
      assert.ok(Math.abs(r.jumps[0].heightM - truth[0].heightM) < 0.05, `forward ${forward} ${fps} fps ${h} m seed ${seed}: ${r.jumps[0].heightM} vs ${truth[0].heightM}`);
    }
    if (Math.abs(forward) <= 0.15 && forward > 0) assert.ok(found > 0, `forward ${forward}: nothing found`);
  }
});
