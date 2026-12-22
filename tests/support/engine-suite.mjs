// The whole measuring core on simulated athletes, one session of each scene. The bench
// (npm run bench) runs many more and prints the figures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTrace } from '../../tools/run-trace.mjs';
import { scene } from './scene.mjs';
import { SCENARIOS, makeScene } from './scenarios.mjs';
import { errorStats, score } from './score.mjs';

export function engineSuite(fps) {
  for (const [name, { group }] of Object.entries(SCENARIOS)) {
    test(`${fps} fps: ${name}`, (t) => {
      const s = scene(makeScene(name, { seed: 7, fps })), { jumps, delays } = runTrace(s), r = score(jumps, s.truth);
      assert.equal(r.missed.length, 0, `missed ${JSON.stringify(r.missed)}`);
      assert.equal(r.falseJumps.length, 0, `false ${JSON.stringify(r.falseJumps)}`);
      assert.equal(r.wrongAthleteSilent, 0, 'given to the wrong athlete without saying so');
      if (group === 'fakes') { assert.equal(jumps.length, 0); return; }
      const e = errorStats(r.errors);
      t.diagnostic(`mean error ${e.meanAbs.toFixed(1)} cm, worst ${e.max.toFixed(1)}`);
      assert.ok(e.meanAbs < 1.8, `mean ${e.meanAbs.toFixed(2)}`);
      // The odd jump is hard to read. It may be further out only if its own range says so.
      for (const { real, jump } of r.rows) {
        const off = 100 * Math.abs(jump.heightM - real.heightM), said = jump.confidence !== 'high' && jump.lowM <= real.heightM && real.heightM <= jump.highM;
        assert.ok(off < 4 || said, `${off.toFixed(1)} cm off (${(100 * jump.lowM).toFixed(1)} to ${(100 * jump.highM).toFixed(1)}, ${jump.confidence}) for ${(100 * real.heightM).toFixed(1)}`);
      }
      assert.ok(Math.max(...delays) < 0.75, `a result came ${Math.max(...delays).toFixed(2)} s after landing`);
      assert.ok(jumps.every((j) => ['high', 'medium', 'low'].includes(j.confidence)));
      if (group === 'bent') assert.ok(jumps.filter((j) => j.flags.some((f) => f.code === 'bent-landing')).length >= 0.8 * jumps.length, 'bent landings not flagged');
      if (group === 'identity-same') assert.ok(r.flaggedIdentity >= 2, 'a mix-up that cannot be settled must be flagged');
      if (group === 'recommended') assert.equal(r.flaggedIdentity, 0, 'flagged for no reason');
    });
  }
}
