// Scene simulator: up to three athletes with full skeletons, filmed by one propped phone.
//
// Each athlete follows a script of movements (the physics come from jump-sim.mjs). Their
// joints are placed in 3D, projected through a pinhole camera (height, tilt, lens, roll),
// and turned into what the pose model would report: 33 landmarks per body with noise that
// is partly shared from frame to frame, visibility scores, bodies in no fixed order,
// missed bodies, and hidden or merged bodies when two people overlap.
//
//   const { frames, truth, colors } = scene({ seed: 1, fps: 60, athletes: [{ x: -1, script }] });
//   frames: [{ t, poses: [33 landmarks], who: [athlete per pose, -1 = nobody], looks }]
//   truth:  [{ athlete, takeoffT, landingT, heightM }] in time order

import { SEGMENTS, rng, oneEuro } from './jump-sim.mjs';

const HIP = 0.95;
const THIGH = 0.44, SHANK = 0.43, ANKLE = 0.08;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };

// Movements that jump-sim does not have. Same contract: { dur, at(s) -> pose, end }.
const flat = (z) => ({ L: { toe: z, heel: z }, R: { toe: z, heel: z } });
const EXTRA = {
  // High knees / marching on the spot: always one foot down.
  march(cfg, ctx) {
    const { floor, distance } = ctx, period = cfg.step ?? 0.4;
    const up = (ph) => (ph < 0.9 ? Math.sin((Math.PI * ph) / 0.9) : 0);
    const foot = (n) => { const u = 0.3 * up(n % 2 < 1 ? n % 2 : 1); return { toe: floor + u, heel: floor + 1.1 * u }; };
    return { dur: cfg.dur ?? 2.4, end: ctx, at: (s) => ({ distance, hip: floor + HIP + 0.015 * Math.sin((2 * Math.PI * s) / period), feet: { L: foot(s / period), R: foot(s / period + 1) } }) };
  },
  // Crouch down (tie a shoe, pick something up) and stand again.
  kneel(cfg, ctx) {
    const { floor, distance } = ctx, dur = cfg.dur ?? 2.5;
    return { dur, end: ctx, at: (s) => {
      const d = 0.5 * smooth(s / 0.6) * (1 - smooth((s - dur + 0.6) / 0.6));
      return { distance, hip: floor + HIP - d, feet: { L: { toe: floor, heel: floor }, R: { toe: floor, heel: floor + 0.3 * d } } };
    } };
  },
  // Weight shifting, small bounces with the toes down, arms loose: what people do while waiting.
  fidget(cfg, ctx) {
    const { floor, distance } = ctx;
    return { dur: cfg.dur ?? 2, end: ctx, sway: cfg.sway ?? 0.04, at: (s) => {
      const b = 0.025 * (1 - Math.cos(2 * Math.PI * 1.3 * s)) / 2;
      return { distance, hip: floor + HIP - 0.02 + b, feet: { L: { toe: floor, heel: floor + b }, R: { toe: floor, heel: floor + b * 0.6 } } };
    } };
  },
  // Out of the picture altogether.
  away(cfg, ctx) {
    return { dur: cfg.dur ?? 2, end: ctx, at: () => ({ distance: ctx.distance, hip: ctx.floor + HIP, feet: flat(ctx.floor), visible: false }) };
  },
};

// An athlete's motion: metres in the room at time t.
function athleteMotion(a) {
  let ctx = { floor: 0, distance: a.z }, t = a.delay ?? 0, x = a.x, yaw = a.yaw ?? 0;
  const segs = [], truth = [];
  const add = (cfg) => {
    // Feet as measured on real jumpers: a high heel at takeoff, and toes that leave slowly.
    const seg = (EXTRA[cfg.type] || SEGMENTS[cfg.type])(cfg.type === 'jump' ? { realFeet: true, heelRise: 0.12, ...cfg } : cfg, ctx);
    const x1 = cfg.toX ?? x + (cfg.drift ?? 0);
    segs.push({ start: t, x0: x, x1, yaw: cfg.yaw ?? yaw, arms: cfg.type === 'jump' ? (cfg.arms ?? 'swing') : 'down', ...seg });
    if (seg.truth) truth.push({ takeoffT: t + seg.truth.localTakeoff, landingT: t + seg.truth.localTakeoff + seg.truth.flightTime, heightM: seg.truth.heightM, bent: (cfg.landBend ?? 0) > 0.06, cfg });
    t += seg.dur; ctx = seg.end; x = x1;
  };
  if (t > 0) segs.push({ start: 0, x0: x, x1: x, yaw, arms: 'down', ...SEGMENTS.stand({ dur: t }, ctx) });
  a.script.forEach(add);
  return {
    truth, end: t,
    at(time) {
      let i = segs.length - 1;
      while (i > 0 && segs[i].start > time) i--;
      const g = segs[i], s = Math.min(time - g.start, g.dur), p = g.at(s);
      const sway = g.sway ? g.sway * Math.sin(2 * Math.PI * 0.6 * s) * Math.min(1, s, Math.max(0, g.dur - s)) : 0;
      return { ...p, x: g.x0 + (g.x1 - g.x0) * smooth(s / g.dur) + sway, footX: g.x0 + (g.x1 - g.x0) * smooth(s / g.dur), yaw: g.yaw, arms: g.arms, k: s / g.dur };
    },
  };
}

// 33 joints in the room: X right, Y up, Z away from the camera. yaw 0 faces the camera,
// 90 faces the right of the picture.
function skeleton(p, stature) {
  const s = stature / 1.78, yaw = (p.yaw * Math.PI) / 180;
  const f = [Math.sin(yaw), -Math.cos(yaw)], l = [Math.cos(yaw), Math.sin(yaw)]; // forward, athlete's left
  const J = new Array(33);
  const put = (i, side, fwd, y, base = p.x) => { J[i] = [base + side * l[0] + fwd * f[0], y, p.distance + side * l[1] + fwd * f[1]]; };
  const hipY = p.hip + HIP * (s - 1);
  const crouch = clamp((HIP + (Math.min(p.feet.L.toe, p.feet.R.toe)) - p.hip) / 0.35, 0, 1.3);
  const lean = 0.75 * crouch;
  const back = -0.18 * crouch; // hips move back in a squat
  for (const [side, sign, foot] of [['L', 1, p.feet.L], ['R', -1, p.feet.R]]) {
    const o = side === 'L' ? 0 : 1;
    put(23 + o, 0.09 * s * sign, back, hipY);
    const ankY = foot.heel + ANKLE * s;
    const pointed = clamp((foot.heel - foot.toe) / 0.2, -1, 1);
    put(27 + o, 0.12 * s * sign, 0, ankY, p.footX);
    put(29 + o, 0.12 * s * sign, -0.05 * s, foot.heel + 0.015, p.footX);
    put(31 + o, 0.13 * s * sign, 0.17 * s * Math.sqrt(1 - pointed * pointed * 0.8), foot.toe + 0.015, p.footX);
    // Knee: two-link leg bending forward.
    const H = J[23 + o], A = J[27 + o];
    const v = [A[0] - H[0], A[1] - H[1], A[2] - H[2]], d = Math.hypot(...v), a = THIGH * s, b = SHANK * s;
    const q = clamp((a * a - b * b + d * d) / (2 * d), 0, a), h = Math.sqrt(Math.max(0, a * a - q * q));
    const u = v.map((c) => c / d);
    let n = [f[0], 0, f[1]]; const dot = n[0] * u[0] + n[2] * u[2]; n = n.map((c, k) => c - dot * u[k]);
    const nl = Math.hypot(...n) || 1;
    J[25 + o] = H.map((c, k) => c + u[k] * q + (n[k] / nl) * h);
  }
  const up = (r) => hipY + r * s * Math.cos(lean), fw = (r) => back + r * s * Math.sin(lean);
  put(11, 0.18 * s, fw(0.5), up(0.5)); put(12, -0.18 * s, fw(0.5), up(0.5));
  const head = 0.72;
  put(0, 0, fw(head) + 0.1, up(head)); put(7, 0.075 * s, fw(head), up(head)); put(8, -0.075 * s, fw(head), up(head));
  for (const i of [1, 2, 3]) put(i, 0.03, fw(head) + 0.09, up(head + 0.03));
  for (const i of [4, 5, 6]) put(i, -0.03, fw(head) + 0.09, up(head + 0.03));
  put(9, 0.02, fw(head) + 0.09, up(head - 0.06)); put(10, -0.02, fw(head) + 0.09, up(head - 0.06));
  // Arms: down, or swung back and overhead through a jump.
  const swing = p.arms === 'swing' ? (p.k < 0.3 ? -0.8 * smooth(p.k / 0.3) : p.k < 0.45 ? -0.8 + 3.6 * smooth((p.k - 0.3) / 0.15) : 2.8 * (1 - smooth((p.k - 0.55) / 0.35))) : 0;
  for (const [o, sign] of [[0, 1], [1, -1]]) {
    const S = 0.5, e = 0.28 * s, w = 0.54 * s;
    put(13 + o, 0.24 * s * sign, fw(S) + e * Math.sin(swing), up(S) - e * Math.cos(swing));
    put(15 + o, 0.26 * s * sign, fw(S) + w * Math.sin(swing), up(S) - w * Math.cos(swing));
    for (const k of [17, 19, 21]) put(k + o, 0.26 * s * sign, fw(S) + (w + 0.08) * Math.sin(swing), up(S) - (w + 0.08) * Math.cos(swing));
  }
  return J;
}

// Angle across the long side of the picture, which is how lenses are usually described.
const longView = ({ vfov, aspect }) => (aspect > 1 ? (360 / Math.PI) * Math.atan(aspect * Math.tan((vfov * Math.PI) / 360)) : vfov);

export function scene(opts = {}) {
  const o = {
    seed: 1, fps: 60, jitter: 0.12, drop: 0.02, tNoise: 0.001,
    noise: 0.007, // landmark sd as a share of leg-scaled body length
    shared: 0.6, // share of the noise that carries over between frames (60 ms)
    miss: 0.004, // chance per frame that the model misses a body
    dropout: 0.004, // chance per second-ish that a body is lost for 0.1–0.3 s
    looks: true, athletes: [],
    smoothing: null, // One-Euro options; the model smooths only when it looks for one person
    ...opts,
    camera: { height: 0.12, tilt: 14, vfov: 45, aspect: 16 / 9, roll: 0, ...opts.camera },
  };
  const rand = rng(o.seed * 7 + 13), cam = o.camera;
  const people = o.athletes.map((a) => ({ stature: 1.78, z: 3.6, ...a }));
  const motions = people.map(athleteMotion);
  const total = Math.max(...motions.map((m) => m.end));
  const tilt = (cam.tilt * Math.PI) / 180, roll = (cam.roll * Math.PI) / 180;
  const F = 0.5 / Math.tan((cam.vfov * Math.PI) / 360);
  const project = ([X, Y, Z]) => {
    const dy = Y - cam.height, zc = Z * Math.cos(tilt) + dy * Math.sin(tilt), yc = dy * Math.cos(tilt) - Z * Math.sin(tilt);
    const u = (F * X) / zc, v = (F * yc) / zc;
    return [0.5 + (u * Math.cos(roll) - v * Math.sin(roll)) / cam.aspect, 0.5 - (u * Math.sin(roll) + v * Math.cos(roll))];
  };
  const colors = people.map((a, i) => a.color ?? [[0.8, 0.2, 0.2, 0.1, 0.1, 0.1], [0.2, 0.35, 0.8, 0.15, 0.15, 0.4], [0.85, 0.85, 0.85, 0.4, 0.4, 0.4]][i % 3]);
  const ar = people.map(() => new Float64Array(66)), lostUntil = people.map(() => -1);
  const filters = people.map(() => (o.smoothing ? Array.from({ length: 66 }, () => oneEuro(o.smoothing)) : null));
  const frames = [], dt = 1 / o.fps;
  let tPrev = -1;
  for (let time = 0; time < total; time += dt * (1 + o.jitter * (2 * rand() - 1))) {
    if (rand() < o.drop) continue;
    const t = Math.max(tPrev + 1e-4, time + o.tNoise * rand.normal());
    const rho = Math.exp(-Math.max(0, t - Math.max(0, tPrev)) / 0.06);
    tPrev = t;
    const bodies = people.map((a, i) => {
      const p = motions[i].at(time);
      if (p.visible === false) { filters[i]?.forEach((f) => f.reset()); return null; }
      const pts = skeleton(p, a.stature).map(project);
      const y = pts.map((q) => q[1]);
      const size = Math.max(...y) - Math.min(...y);
      const cx = (pts[23][0] + pts[24][0]) / 2;
      if (cx < -0.02 || cx > 1.02) return null;
      const w = (0.24 * size) / cam.aspect; // half-width of the body in the picture
      return { i, pts, size, cx, w, z: p.distance, yaw: p.yaw, seed: a };
    });
    const poses = [], who = [], looks = [];
    bodies.forEach((b) => {
      if (!b) return;
      if (rand() < o.miss) return;
      if (t > lostUntil[b.i] && rand() < o.dropout * dt * 4) lostUntil[b.i] = t + 0.1 + 0.2 * rand();
      if (t < lostUntil[b.i]) return;
      // Someone nearer, standing in front: the far body is hidden, merged with the near one, or noisy.
      const front = bodies.find((c) => c && c !== b && c.z < b.z && Math.abs(c.cx - b.cx) < 0.6 * (c.w + b.w));
      let src = b, extra = 1;
      if (front) {
        const cover = 1 - Math.abs(front.cx - b.cx) / (0.6 * (front.w + b.w));
        const r = rand();
        if (r < 0.75 * cover + 0.1) return;
        if (r < 0.75 * cover + 0.25) src = front;
        extra = 2.5;
      }
      const sd = o.noise * extra * src.size * 0.75, side = Math.abs(Math.sin((src.yaw * Math.PI) / 180));
      const n = ar[b.i], ks = Math.sqrt(o.shared), kw = Math.sqrt(1 - o.shared), fr = Math.sqrt(1 - rho * rho);
      const lm = src.pts.map(([px, py], k) => {
        n[2 * k] = rho * n[2 * k] + fr * rand.normal();
        n[2 * k + 1] = rho * n[2 * k + 1] + fr * rand.normal();
        const quiet = k >= 23 && k <= 24 ? 0.7 : 1;
        let x = px + (sd * quiet * (ks * n[2 * k] + kw * rand.normal())) / cam.aspect;
        let y = py + sd * quiet * (ks * n[2 * k + 1] + kw * rand.normal());
        const g = filters[b.i];
        if (g) { x = g[2 * k](x, t, src.size); y = g[2 * k + 1](y, t, src.size); }
        const farLeg = side > 0.5 && k >= 23 && (k % 2 === 1) === (Math.sin((src.yaw * Math.PI) / 180) > 0);
        const out = x < 0 || x > 1 || y < 0 || y > 1;
        const vis = clamp((out ? 0.25 : farLeg ? 0.4 : 0.93) - (extra > 1 ? 0.25 : 0) + 0.06 * rand.normal(), 0.02, 1);
        return { x, y, visibility: vis };
      });
      poses.push(lm);
      who.push(src === b ? b.i : -1);
      looks.push(o.looks ? colors[src.i].map((c) => c + 0.03 * rand.normal()) : null);
    });
    // The model lists bodies in no useful order.
    const order = poses.map((_, k) => k).sort(() => rand() - 0.5);
    frames.push({ t, poses: order.map((k) => poses[k]), who: order.map((k) => who[k]), looks: order.map((k) => looks[k]) });
  }
  const truth = motions.flatMap((m, athlete) => m.truth.map((j) => ({ athlete, ...j }))).sort((a, b) => a.takeoffT - b.takeoffT);
  return { frames, truth, colors, aspect: cam.aspect, tilt: cam.tilt, roll: -cam.roll, longView: longView(cam), athletes: people.length, duration: total };
}
