// The scenes the app is judged on. Each returns options for scene(). "u" is a seeded
// random source, so a given seed always gives the same session.

import { rng } from './jump-sim.mjs';

const stand = (dur) => ({ type: 'stand', dur });
const jump = (height, o = {}) => ({ type: 'jump', height, ...o });
const between = (u, a, b) => a + (b - a) * u();

// Three athletes in a line, one after another, 3 to 5 s apart, five rounds. While waiting
// they stand, shift their weight and shuffle a little.
function session(u, { n = 3, rounds = 5, gap = [3, 5], yaw = 0, z = 3.6, spread = 1.05, wait = 'mixed', jumpOpts = () => ({}), heights = [0.2, 0.65] } = {}) {
  const base = Array.from({ length: n }, () => between(u, heights[0], heights[1]));
  const people = base.map((h, i) => ({
    x: (i - (n - 1) / 2) * spread + between(u, -0.08, 0.08), z: z + between(u, -0.15, 0.15), yaw,
    stature: between(u, 1.55, 1.95), script: [], clock: 0,
  }));
  let start = 1.5;
  for (let r = 0; r < rounds; r++) for (let i = 0; i < n; i++) {
    const p = people[i], fill = start - p.clock;
    if (fill > 0) {
      if (wait === 'mixed' && fill > 2.5) {
        const f = between(u, 0.8, fill - 1.4);
        p.script.push(stand(0.4), { type: 'fidget', dur: f, sway: between(u, 0, 0.05) }, stand(fill - f - 0.4));
      } else p.script.push(wait === 'restless' ? { type: 'fidget', dur: fill, sway: between(u, 0.02, 0.06) } : stand(fill));
      p.clock = start;
    }
    const h = Math.max(0.15, base[i] * between(u, 0.88, 1.08));
    const v = Math.sqrt(2 * 9.80665 * h), forward = between(u, -0.08, 0.08);
    const o = { footDelay: between(u, 0, 0.02), landDelay: between(u, 0, 0.02), cmDepth: between(u, 0.15, 0.35), heelRise: between(u, 0.05, 0.09), landBend: between(u, 0, 0.03), swap: u() < 0.5, forward, ...jumpOpts(u, r, i) };
    p.script.push({ ...jump(h, o), drift: between(u, -0.06, 0.06) });
    p.clock += 0.45 + 0.28 + (2 * v) / 9.80665 + 0.8;
    start += between(u, gap[0], gap[1]);
  }
  people.forEach((p) => p.script.push(stand(1.2)));
  return { athletes: people.map(({ clock, ...p }) => p) };
}

const low = { height: 0.12, tilt: 14, vfov: 45 };

export const SCENARIOS = {
  // ---- the recommended setup
  'front, one after another': { group: 'recommended', make: (u) => ({ ...session(u), camera: low }) },
  'front, close together (1-2 s)': { group: 'recommended', make: (u) => ({ ...session(u, { gap: [0.9, 1.8] }), camera: low }) },
  'front, at the same time': { group: 'recommended', make: (u) => ({ ...session(u, { gap: [0, 0.35], rounds: 1 }), camera: low, repeat: 1 }) },
  'front, never standing still': { group: 'recommended', make: (u) => ({ ...session(u, { wait: 'restless' }), camera: low }) },
  'front, two athletes': { group: 'recommended', make: (u) => ({ ...session(u, { n: 2, spread: 1.4 }), camera: low }) },
  // ---- other placements
  'front, phone on a table': { group: 'placement', make: (u) => ({ ...session(u, { z: 3.8 }), camera: { height: 0.75, tilt: 3, vfov: 45 } }) },
  'front, tripod at 1.4 m': { group: 'placement', make: (u) => ({ ...session(u, { z: 4 }), camera: { height: 1.4, tilt: -8, vfov: 45 } }) },
  'front, phone held upright': { group: 'placement', make: (u) => ({ ...session(u, { z: 4.6, spread: 0.85 }), camera: { height: 0.12, tilt: 12, vfov: 65, aspect: 9 / 16 } }) },
  'front, tilted 6 degrees sideways': { group: 'placement', make: (u) => ({ ...session(u), camera: { ...low, roll: 6 } }) },
  'diagonal, 45 degrees': { group: 'placement', make: (u) => ({ ...session(u, { yaw: 45 }), camera: low }) },
  'side-on': { group: 'placement', make: (u) => ({ ...session(u, { yaw: 90, spread: 1.2 }), camera: low }) },
  // ---- landings that inflate the height
  'bent-knee landings': { group: 'bent', make: (u) => ({ ...session(u, { rounds: 3, heights: [0.3, 0.6], jumpOpts: (v) => ({ landBend: between(v, 0.1, 0.16) }) }), camera: low }) },
  'knees tucked in the air': { group: 'tuck', make: (u) => ({ ...session(u, { rounds: 3, heights: [0.3, 0.6], jumpOpts: (v) => ({ tuck: between(v, 0.08, 0.15) }) }), camera: low }) },
  // ---- movement that is not a jump
  'fakes: squats, calf raises, marching, kneeling': { group: 'fakes', make: (u) => ({
    camera: low, athletes: [-1.05, 0, 1.05].map((x) => ({ x, z: 3.6, stature: between(u, 1.55, 1.95), script: [
      stand(1.2), ...[{ type: 'squat' }, { type: 'calfRaise', reps: 4, rise: 0.1 }, { type: 'march' }, { type: 'kneel' }, { type: 'fidget', dur: 3, sway: 0.08 }, { type: 'squat', depth: 0.5, dur: 0.9 }, { type: 'calfRaise', reps: 3, rise: 0.12 }]
        .sort(() => u() - 0.5).flatMap((m) => [m, stand(between(u, 0.3, 1.2))]), jump(0.05), stand(1)] })),
  }) },
  'fakes: walking, stepping in and out': { group: 'fakes', make: (u) => ({
    camera: low, athletes: [-1.05, 0, 1.05].map((x, i) => ({ x: x < 0 ? -3.2 : x > 0 ? 3.2 : 0, z: i === 1 ? 5.5 : 3.6, script: [
      { type: 'walk', toX: x, to: 3.6, dur: between(u, 1.8, 3) }, stand(between(u, 0.5, 2)), { type: 'walk', to: between(u, 2.8, 4.4), dur: 2 }, stand(1),
      { type: 'walk', toX: i === 1 ? 0.2 : x * 3, dur: 2.2, yaw: x < 0 ? -90 : 90 }, { type: 'away', dur: 1.5 }, { type: 'walk', toX: x, to: 3.6, dur: 2.2 }, stand(1.5)] })),
  }) },
  // ---- who is who
  'crossing over, different clothes': { group: 'identity', make: (u) => crossing(u) },
  'crossing over, same clothes': { group: 'identity-same', make: (u) => ({ ...crossing(u), sameKit: true }) },
  'leaving the picture and coming back': { group: 'identity', make: (u) => ({
    camera: low, athletes: [-1.05, 0, 1.05].map((x, i) => ({ x, z: 3.6, script: [stand(1.5 + i * 0.7), jump(0.4), stand(3 - i * 0.7),
      ...(i === 2 ? [{ type: 'walk', toX: 3.4, dur: 1.6, yaw: 90 }, { type: 'away', dur: 2 }, { type: 'walk', toX: x, dur: 1.6, yaw: -90 }] : [stand(5.2)]),
      stand(1 + i * 0.6), jump(0.35), stand(1.2)] })),
  }) },
};

// The two on the left swap places, one passing in front; then everyone jumps again.
function crossing(u) {
  const a = -1.05, b = 0;
  return { camera: low, athletes: [
    { x: a, z: 3.6, script: [stand(1.5), jump(0.4), stand(2.5), { type: 'walk', toX: b, to: 3.2, dur: 2.2, yaw: 90 }, stand(1.5), jump(0.42), stand(1.5)] },
    { x: b, z: 3.6, script: [stand(2.4), jump(0.3), stand(1.7), { type: 'walk', toX: a, to: 3.8, dur: 2.2, yaw: -90 }, stand(2.2), jump(0.31), stand(1.5)] },
    { x: 1.05, z: 3.6, script: [stand(3.2), jump(between(u, 0.4, 0.6)), stand(6), jump(0.5), stand(1.5)] },
  ] };
}

export function makeScene(name, { seed = 1, fps = 60, noise } = {}) {
  const u = rng(seed * 101 + name.length * 7919);
  const s = SCENARIOS[name].make(u);
  if (s.sameKit) s.athletes.forEach((a) => { a.color = [0.2, 0.3, 0.7, 0.1, 0.1, 0.15]; });
  return { seed: seed * 31 + fps, fps, ...(noise ? { noise } : {}), ...s };
}
