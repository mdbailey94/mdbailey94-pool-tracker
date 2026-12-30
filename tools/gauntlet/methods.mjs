// Ways of turning a person's track into jump heights, to be raced against each other.
// Each takes one athlete's samples (see legSample in src/pose.js), with time in seconds, and
// returns [{ takeoffT, landingT, flightTime, heightM }].
//
// The app's own two (live, and with hindsight) are run by gauntlet.mjs through src/engine.js.

import { G, analyseLanes, estimateHeight, heightFromFlightTime } from '../../src/jump.js';

const BODY_M = 1.35; // typical adult shoulder-ankle length
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

// y = a + b t + c t^2, least squares.
function parabola(ts, ys) {
  const S = [0, 0, 0, 0, 0], R = [0, 0, 0];
  ts.forEach((t, i) => { let p = 1; for (let k = 0; k < 5; k++) { S[k] += p; if (k < 3) R[k] += p * ys[i]; p *= t; } });
  const det = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const M = [S[0], S[1], S[2], S[1], S[2], S[3], S[2], S[3], S[4]], D = det(M);
  return [0, 1, 2].map((c) => det(M.map((v, i) => (i % 3 === c ? R[Math.floor(i / 3)] : v))) / D);
}

// Several methods start from the same two things, so each is worked out once per track.
const once = (f) => { const seen = new WeakMap(); return (x) => { if (!seen.has(x)) seen.set(x, f(x)); return seen.get(x); }; };
const appReading = once((samples) => analyseLanes([samples], { rates: [1] }).lanes[0] || []);

// Moments when both feet are off the floor. The floor is taken from the second or so around
// each frame, so nobody has to stand still first.
const MARGIN = 0.035, AROUND = 0.9, EVERY = 0.05; // share of body length; s; s between looks at the floor
const flights = once((samples) => {
  const S = samples.filter((s) => s.visible && s.bodyLen > 0);
  if (S.length < 8) return [];
  const L = median(S.map((s) => s.bodyLen));
  let lo = 0, hi = 0, at = -Infinity, gl, gr;
  const lift = S.map((s) => {
    if (s.t - at >= EVERY) {
      at = s.t;
      while (S[lo].t < s.t - AROUND) lo++;
      while (hi < S.length && S[hi].t <= s.t + AROUND) hi++;
      const w = S.slice(lo, hi);
      gl = quantile(w.map((q) => q.footL), 0.75); gr = quantile(w.map((q) => q.footR), 0.75);
    }
    return { gl, gr, low: Math.min(gl - s.footL, gr - s.footR) / L };
  });
  const out = [];
  for (let i = 1; i < S.length - 1; i++) {
    if (!(lift[i].low > MARGIN) || lift[i - 1].low > MARGIN) continue;
    let j = i;
    while (j + 1 < S.length && lift[j + 1].low > MARGIN && S[j + 1].t - S[j].t < 0.2) j++;
    const span = S[j].t - S[i].t;
    if (j < S.length - 1 && j - i >= 2 && span > 0.08 && span < 1.1) out.push({ S, i, j, L, ground: lift[(i + j) >> 1], span });
    i = j;
  }
  return out;
});

// The hips must have moved like a thrown body of about human size.
function hipArc({ S, i, j, L }) {
  const air = S.slice(i, j + 1), tm = (S[i].t + S[j].t) / 2;
  const [a, b, c] = parabola(air.map((s) => s.t - tm), air.map((s) => s.hipY));
  const scale = G / (2 * c), bodyM = L * scale; // scale: metres per picture height
  return { at: (t) => a + b * (t - tm) + c * (t - tm) ** 2, c, scale, bodyM, top: a - (b * b) / (4 * c), ok: c > 0 && bodyM > 0.55 && bodyM < 3 };
}

// 1. What most scripts do: the time the feet spend above a line.
export function feetAboveLine(samples) {
  return flights(samples).map(({ S, i, j }) => {
    const takeoffT = (S[i - 1].t + S[i].t) / 2, landingT = (S[j].t + S[j + 1].t) / 2, T = landingT - takeoffT;
    return { takeoffT, landingT, flightTime: T, heightM: heightFromFlightTime(T) };
  });
}

// 2. The other common way: how far the hips rise in the picture, scaled by body size.
export function hipRise(samples) {
  return flights(samples).map((f) => {
    const { S, i, j, L } = f, takeoffT = (S[i - 1].t + S[i].t) / 2, landingT = (S[j].t + S[j + 1].t) / 2;
    const before = S.filter((s) => s.t > takeoffT - 1.5 && s.t < takeoffT - 0.05).map((s) => s.hipY);
    const standing = before.length ? quantile(before, 0.2) : S[i - 1].hipY;
    return { takeoffT, landingT, flightTime: landingT - takeoffT, heightM: Math.max(0, ((standing - Math.min(...S.slice(i, j + 1).map((s) => s.hipY))) * BODY_M) / L) };
  });
}

// 3. Gravity as the ruler: the bend of the hips' arc gives metres, whatever the distance.
export function gravityArc(samples) {
  return flights(samples).map((f) => {
    const { S, i, j } = f, arc = hipArc(f), takeoffT = (S[i - 1].t + S[i].t) / 2, landingT = (S[j].t + S[j + 1].t) / 2;
    if (!arc.ok) return null;
    return { takeoffT, landingT, flightTime: landingT - takeoffT, heightM: Math.max(0, (arc.at(takeoffT) - arc.top) * arc.scale) };
  }).filter(Boolean);
}

// 4. One curve for the whole jump: feet flat, then an arc, then flat again, fitted to each
// foot in one go. A second term lets the knees tuck. Takeoff and landing are whatever makes
// the curve fit best, so every frame helps to place them.
export const wholeCurve = once((samples) => flights(samples).map((f) => {
    const { S, i, j, L, ground } = f, arc = hipArc(f);
    if (!arc.ok) return null;
    const t0 = S[i].t, t1 = S[j].t, near = S.filter((s) => s.t > t0 - 0.16 && s.t < t1 + 0.16);
    const flat = (foot, from, to, other) => { const w = S.filter((s) => s.t >= from && s.t <= to).map((s) => s[foot]); return w.length >= 3 ? median(w) : other; };
    const g = {
      l0: flat('footL', t0 - 0.3, t0 - 0.05, ground.gl), l1: flat('footL', t1 + 0.05, t1 + 0.3, ground.gl),
      r0: flat('footR', t0 - 0.3, t0 - 0.05, ground.gr), r1: flat('footR', t1 + 0.05, t1 + 0.3, ground.gr),
    };
    if (Math.max(Math.abs(g.l0 - g.l1), Math.abs(g.r0 - g.r1)) > 0.12 * L) return null; // stepped up, or walked
    const pts = near.map((s) => ({ t: s.t, l: s.footL, r: s.footR }));
    const costOf = (feet) => (a, b) => {
      const T = b - a; let xx = 0, xy = 0, zz = 0, xz = 0, yz = 0;
      if (T < 0.1) return Infinity;
      const all = [];
      for (const p of pts) {
        const k = Math.min(1, Math.max(0, (p.t - a) / T)), arcAt = p.t > a && p.t < b ? (p.t - a) * (b - p.t) : 0, tuck = arcAt ? Math.sin(Math.PI * k) ** 2 : 0;
        for (const x of feet) {
          const u = g[`${x}0`] + (g[`${x}1`] - g[`${x}0`]) * k - p[x];
          xx += arcAt * arcAt; zz += tuck * tuck; xz += arcAt * tuck; xy += arcAt * u; yz += tuck * u;
          all.push([arcAt, tuck, u]);
        }
      }
      const A = xx + 1e-12, B = zz + 1e-9, D = A * B - xz * xz;
      let p = (xy * B - xz * yz) / D, q = (A * yz - xz * xy) / D;
      if (q < 0) { q = 0; p = xy / A; }
      return all.reduce((s, [x, z, u]) => s + Math.min((u - p * x - q * z) ** 2, (0.04 * L) ** 2), 0);
    };
    const fit = (feet) => {
      const cost = costOf(feet); let best = { c: Infinity };
      const search = (a0, b0, reach, step) => { for (let a = a0 - reach; a <= a0 + reach + 1e-9; a += step) for (let b = b0 - reach; b <= b0 + reach + 1e-9; b += step) { const c = cost(a, b); if (c < best.c) best = { c, a, b }; } };
      search(t0 - 0.02, t1 + 0.02, 0.07, 0.01);
      if (Number.isFinite(best.c)) search(best.a, best.b, 0.009, 0.0015);
      return best;
    };
    // The jump runs from the last foot off the floor to the first one back on it.
    const left = fit(['l']), right = fit(['r']);
    if (!Number.isFinite(left.c + right.c)) return null;
    const best = { a: Math.max(left.a, right.a), b: Math.min(left.b, right.b) }, T = best.b - best.a;
    if (!(T > 0.12 && T < 1.1)) return null;
    const dropM = (arc.at(best.b) - arc.at(best.a)) * arc.scale;
    return { takeoffT: best.a, landingT: best.b, flightTime: T, heightM: estimateHeight({ flightTime: T, frames: j - i + 1, dropM, foldM: 0 }).heightM, bodyM: arc.bodyM };
  }).filter(Boolean));

const overlap = (a, b) => a.takeoffT < b.landingT && b.takeoffT < a.landingT;

// 5. The app's hindsight reading where it has one, and the whole curve for jumps it missed.
export function appThenCurve(samples) {
  const app = appReading(samples);
  return [...app, ...wholeCurve(samples).filter((c) => !app.some((a) => overlap(a, c)))].sort((a, b) => a.takeoffT - b.takeoffT);
}

// 6. Both, averaged where both saw the jump.
export function average(samples) {
  const app = appReading(samples), curve = wholeCurve(samples);
  const both = app.map((a) => { const c = curve.find((k) => overlap(a, k)); return c ? { ...a, takeoffT: (a.takeoffT + c.takeoffT) / 2, landingT: (a.landingT + c.landingT) / 2, flightTime: (a.flightTime + c.flightTime) / 2, heightM: (a.heightM + c.heightM) / 2 } : a; });
  return [...both, ...curve.filter((c) => !app.some((a) => overlap(a, c)))].sort((a, b) => a.takeoffT - b.takeoffT);
}

export const METHODS = {
  'feet above a line': feetAboveLine,
  'hip rise by body size': hipRise,
  'gravity arc': gravityArc,
  'whole curve': wholeCurve,
  'app, then curve': appThenCurve,
  'app and curve averaged': average,
};
