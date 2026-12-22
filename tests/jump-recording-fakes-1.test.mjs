import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyseRecording } from '../src/jump.js';
import { simulate } from './support/jump-sim.mjs';
import { NON_JUMPS } from './support/jumps.mjs';

// The slowest test there is, so it is in three files that run side by side.
test('recording: non-jumps give no reading at any play rate, part 1 of 3', () => {
  for (const [name, script] of Object.entries(NON_JUMPS).filter((_, i) => i % 3 === 0)) for (const fps of [30, 60, 120]) for (let seed = 1; seed <= 5; seed++) {
    const { samples } = simulate({ seed: seed * 77 + fps, fps, noise: 0.008, smoothing: {}, script });
    const r = analyseRecording(samples);
    assert.equal(r.jumps.length, 0, `${name} at ${fps} fps seed ${seed}: read as a ${(r.jumps[0]?.heightM * 100).toFixed(1)} cm jump at ${r.rate}x`);
  }
});
