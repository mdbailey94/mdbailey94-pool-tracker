// Shared by the single-jump tests.

import { JumpDetector } from '../../src/jump.js';
import { simulate, run } from './jump-sim.mjs';

export const stand = (dur = 1.5) => ({ type: 'stand', dur });
const HEIGHTS = [0.15, 0.25, 0.35, 0.5, 0.65, 0.8];

// One jump per stream with varied camera distance and foot asymmetry; returns errors in cm.
export function sweep({ fps, noise, seeds = 20, jump = {}, smoothing = {} }) {
  const errs = [], misses = [];
  for (const h of HEIGHTS) for (let seed = 1; seed <= seeds; seed++) {
    const u = ((seed * 7919 + h * 1000) % 97) / 97; // deterministic spread in [0, 1)
    const { samples, truth } = simulate({
      seed: seed * 1009 + Math.round(h * 100) * 31 + fps, fps, noise, smoothing, distance: 2.5 + 2 * u,
      script: [stand(1.2), { type: 'jump', height: h, swap: seed % 2 === 0, footDelay: 0.02 * u, landDelay: 0.02 * (1 - u), ...jump }, stand(0.8)],
    });
    const det = new JumpDetector();
    const { jumps } = run(det, samples);
    if (jumps.length !== 1) misses.push(`${h} m seed ${seed}: ${jumps.length} jumps (${det.lastReject})`);
    else errs.push((jumps[0].heightM - truth[0].heightM) * 100);
  }
  const abs = errs.map(Math.abs).sort((a, b) => a - b);
  return {
    misses, n: errs.length,
    mean: abs.reduce((a, b) => a + b, 0) / abs.length,
    bias: errs.reduce((a, b) => a + b, 0) / errs.length,
    p90: abs[Math.floor(0.9 * abs.length)],
    max: abs.at(-1),
    within1: abs.filter((e) => e <= 1).length / abs.length,
  };
}
export const fmt = (s) => `n=${s.n} mean ${s.mean.toFixed(2)} bias ${s.bias.toFixed(2)} p90 ${s.p90.toFixed(2)} max ${s.max.toFixed(2)} cm, ${(100 * s.within1).toFixed(0)}% within 1 cm`;

// Movement that must not be counted.
export const NON_JUMPS = {
  'standing still': [stand(6)],
  'walking into view': [{ type: 'walk', to: 3, dur: 2.5 }, stand(2)],
  'walking away from the camera': [stand(), { type: 'walk', to: 4, dur: 2.2 }, stand(2)],
  'walking towards the camera': [stand(), { type: 'walk', to: 2.3, dur: 2.2 }, stand(2)],
  squats: [stand(), { type: 'squat' }, { type: 'squat', depth: 0.5, dur: 1.2 }, stand()],
  'calf raises': [stand(), { type: 'calfRaise', reps: 4, rise: 0.1 }, stand()],
  'stepping onto a box': [stand(), { type: 'stepUp' }, stand(1.5)],
  'hopping up onto a box': [stand(), { type: 'jump', height: 0.3, landFloor: 0.25 }, stand(1.5)],
  'tracking dropouts': [stand(), { type: 'dropout', dur: 0.1 }, stand(0.5), { type: 'dropout', dur: 0.6 }, stand(2)],
  'landmark glitches (1–3 frames)': [stand(), { type: 'glitch', dur: 0.03 }, stand(1), { type: 'glitch', dur: 0.05 }, stand(1), { type: 'glitch', dur: 0.1, offset: 0.3 }, stand(1)],
  'leaving the frame mid-air': [stand(), { type: 'jump', height: 0.4, vanishAfter: 0.12 }, { type: 'dropout', dur: 1 }],
};
