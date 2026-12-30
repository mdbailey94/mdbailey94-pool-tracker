// When the feet left the floor and when they touched it again, to a few milliseconds, from
// frames that may be a tenth of a second apart.
//
// No single frame shows either moment, so every frame around the jump is used at once. In
// the air a foot follows a gravity arc, and one curve is fitted to each foot from standing,
// through the arc, to standing: whatever takeoff and landing make it fit best are the answer.
// Three things keep it honest when frames are few:
//
// - Gravity. How sharply the arc bends is known from the body's size in the picture, and
//   sharpened by the hips' own arc. So a handful of frames is enough.
// - Real feet. The toes do not go straight into free flight. The foot is still pointing down
//   as it leaves, so they start up slowly, and they reach for the floor a little before they
//   land. Ignoring that reads real jumps about 3 cm low.
// - How much the feet point, seen in the picture, sets the size of that. A foot that stays
//   flat gets no allowance.
//
// The foot's path was learned from force plates on half of 43 people and checked on the other
// half: see docs/GAUNTLET.md. Lengths here are shares of body length (shoulder to ankle).

const G = 9.80665;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
export const CONTACT = {
  edge: 0.010, // how far the toes press below their standing level as they leave and touch
  up: 0.034, down: 0.012, // how far they trail free flight once off the floor, and before landing
  ramp: 0.08, // s over which that builds up
  point: 0.114, most: 2, // the pointing (heel above toes) all of these go with, and the most times over it counts
  body: 1.35, bodySd: 0.12, // shoulder-ankle length (m), and how far off that may be, as a share
  noise: 0.008, tuckSd: 0.05, // landmark noise; how far knees usually lift the feet
  window: 0.12, // s of standing used either side
  low: 0.15, lowWeight: 0.1, // frames this near the floor (share of the peak) are blurred by the pose model's smoothing
};

// How badly one foot fits a takeoff at a and a landing at b, with the best arc (its bend kept
// near `bend`) and the best knee tuck for that pair.
function costOf(pts, foot, o, { bend, weight, land, pushOff, touchDown, from, to }) {
  const s2 = o.noise ** 2, tuckW = 1 / o.tuckSd ** 2, n = pts.length, X = new Float64Array(n), Z = new Float64Array(n), Y = new Float64Array(n);
  const peak = Math.max(...pts.map((p) => p[foot])), W = pts.map((p) => (p[foot] > o.low * peak || p.t < from || p.t > to ? 1 : o.lowWeight));
  return (a, b) => {
    const T = b - a;
    if (T < 0.1) return Infinity;
    let xx = weight, xy = weight * bend, zz = tuckW, xz = 0, zy = 0;
    for (let i = 0; i < n; i++) {
      const t = pts[i].t;
      let level, arc = 0, tuck = 0;
      if (t <= a) level = -o.edge * pushOff * Math.max(0, 1 + (t - a) / 0.1);
      else if (t >= b) level = land - o.edge * touchDown * Math.max(0, 1 - (t - b) / 0.05);
      else {
        const k = (t - a) / T;
        const trail = pushOff * (o.edge + (o.up - o.edge) * Math.min(1, (t - a) / o.ramp));
        const reach = touchDown * (o.edge + (o.down - o.edge) * Math.min(1, (b - t) / o.ramp));
        level = land * k - trail * (1 - k) - reach * k;
        arc = (t - a) * (b - t);
        tuck = Math.sin(Math.PI * k) ** 2;
      }
      const y = pts[i][foot] - level, w = W[i];
      X[i] = arc; Z[i] = tuck; Y[i] = y;
      xx += (w * arc * arc) / s2; xz += (w * arc * tuck) / s2; zz += (w * tuck * tuck) / s2; xy += (w * arc * y) / s2; zy += (w * tuck * y) / s2;
    }
    const D = xx * zz - xz * xz, c = (xy * zz - xz * zy) / D, q = (xx * zy - xz * xy) / D;
    let cost = weight * (c - bend) ** 2 + tuckW * q * q;
    for (let i = 0; i < n; i++) cost += W[i] * Math.min(16, (Y[i] - c * X[i] - q * Z[i]) ** 2 / s2); // one wild frame cannot steer it
    return cost;
  };
}

// samples: [{ t, l, r, pl, pr }] around one jump: foot heights in the picture (y down) and how
//   far each heel is above its toes (pl, pr; optional).
// base: the same standing still, with L, the body length in the picture. land: standing levels after.
// first, last: times of the first and last frame with both feet clearly up.
// hips: { bend, sd } of the hips' arc in picture heights per s², when it could be measured.
// backwards: the clip is being played in reverse.
export function contactTimes({ samples, base, land = base, first, last, hips = null, backwards = false }, options = {}) {
  const o = { ...CONTACT, ...options }, L = base.L, gaps = [];
  for (let i = 1; i < samples.length; i++) gaps.push(samples[i].t - samples[i - 1].t);
  if (samples.length < 5 || !(L > 0)) return null;
  const frame = median(gaps);
  // The frames either side of the flight: it began and ended somewhere in those gaps, which are
  // one frame long unless tracking was lost.
  const before = samples.findLast((s) => s.t < first)?.t, after = samples.find((s) => s.t > last)?.t;
  if (before === undefined || after === undefined) return null;

  // The arc's bend: gravity seen at this body's size, then the hips' own arc.
  const typical = G / (2 * o.body);
  let weight = 1 / (typical * o.bodySd) ** 2, bend = typical;
  if (hips && hips.bend > 0) {
    const w = 1 / ((hips.sd / L) ** 2 + (0.06 * typical) ** 2);
    bend = (bend * weight + (hips.bend / L) * w) / (weight + w);
    weight += w;
  }

  const lift = samples.map((s) => ({ t: s.t, l: (base.l - s.l) / L, r: (base.r - s.r) / L }));
  const pts = lift.filter((s) => s.t > before - o.window && s.t < after + o.window);
  const pointing = (key, from, to) => {
    const v = samples.filter((s) => s.t >= from && s.t <= to).map((s) => (s[key] - base[key]) / L).filter(Number.isFinite);
    return v.length ? Math.min(o.most, Math.max(0, v.reduce((a, b) => a + b, 0) / v.length / o.point)) : 0;
  };
  const path = backwards ? { ...o, up: o.down, down: o.up } : o, span = Math.max(0.09, frame);
  const fit = (foot) => {
    const pushOff = pointing(`p${foot}`, first - frame / 2, first + span), touchDown = pointing(`p${foot}`, last - span, last + frame / 2);
    const cost = costOf(pts, foot, path, {
      bend, weight, from: first - frame, to: last + frame, land: (base[foot] - land[foot]) / L,
      pushOff, touchDown,
    });
    let best = { cost: Infinity, trail: path.up * pushOff * L, reach: path.down * touchDown * L };
    const search = (a0, a1, b0, b1, step) => {
      for (let a = a0; a <= a1 + 1e-9; a += step) for (let b = b0; b <= b1 + 1e-9; b += step) {
        const c = cost(a, b);
        if (c < best.cost) best = { ...best, cost: c, a, b };
      }
    };
    search(Math.min(first - 0.09, before - 0.05), first + 0.05, last - 0.05, Math.max(last + 0.09, after + 0.05), 0.01);
    for (const [r, step] of [[0.008, 0.002], [0.0015, 0.0005]]) if (Number.isFinite(best.cost)) search(best.a - r, best.a + r, best.b - r, best.b + r, step);
    return best;
  };
  // trail, reach: how far below free flight each foot ran (picture heights), for the caller's own fit.
  // In the air from the last foot off the floor to the first one back on it.
  const l = fit('l'), r = fit('r');
  if (!Number.isFinite(l.cost + r.cost)) return null;
  return { takeoffT: Math.max(l.a, r.a), landingT: Math.min(l.b, r.b), l, r };
}
