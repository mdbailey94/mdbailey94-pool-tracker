// Who is who. The pose model lists bodies in no fixed order and forgets them when they
// overlap or leave the picture. This keeps each body tied to one athlete, using where they
// were, how they were moving and what they are wearing, and says when it cannot be sure.
// Pure: no DOM.
//
// Bodies: { x, size, look }. x and size are in picture heights (x left to right as the
// viewer sees it), look is a short list of clothing colours (0..1), or null.

const NEAR = 0.42; // bodies this close (in body lengths) hide each other
const APART = 0.52; // and this far apart they are two separate people again
const CROSSED = 0.25; // never closer than this: they brushed past, nobody was hidden
const LOOK_SD = 0.06; // how much one person's colours vary from moment to moment
const DISTINCT = 2.2; // colours this many sd apart (per colour, root mean square) tell people apart
const LOOKS_NEEDED = 5; // colour samples needed before a mix-up is settled
const RETURN_S = 1.2; // back within this long, near where they were: the same person

const lookGap = (a, b) => (a && b ? Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / a.length) / LOOK_SD : NaN);

// Every way to give bodies to slots (at most 3 of each, so at most 34 ways).
function* pairings(slots, bodies, used = new Set(), i = 0) {
  if (i === slots) { yield []; return; }
  for (let b = -1; b < bodies; b++) {
    if (b >= 0 && used.has(b)) continue;
    if (b >= 0) used.add(b);
    for (const rest of pairings(slots, bodies, used, i + 1)) yield [b, ...rest];
    if (b >= 0) used.delete(b);
  }
}

export class Identity {
  constructor(n) {
    this.n = n;
    this.locked = false;
    this.slots = Array.from({ length: n }, () => ({ x: NaN, vx: 0, size: NaN, look: null, looks: 0, seen: -Infinity, home: NaN, sure: true }));
    this.close = new Map(); // pairs that are, or have just been, too close to tell apart
    this.since = -Infinity;
  }

  // Colours are worth sampling on every frame while two people are being told apart.
  get wantsLooks() { return this.close.size > 0 || this.slots.some((s) => this.locked && s.returning); }

  // From here on each slot is a person, not a place.
  lock() {
    this.locked = true;
    this.slots.forEach((s) => { s.home = s.x; });
  }

  // width: the picture's width, in picture heights. Returns, per slot, the index of its
  // body (or -1), and whether the match is certain. moved: slots now holding someone else.
  update(t, bodies, width = 1) {
    const moved = new Set();
    const got = this.locked ? this.match(t, bodies) : this.arrange(bodies, width);
    this.slots.forEach((s, i) => {
      const b = bodies[got[i]];
      if (!b) return;
      const dt = t - s.seen;
      if (dt > 0 && dt < 0.3) {
        const v = (b.x - s.x) / dt;
        s.vx += Math.min(1, dt / 0.15) * (v - s.vx);
      } else s.vx = 0;
      if (Math.abs(b.x - s.x) > 0.6 * b.size && !(this.locked && dt < 0.5)) moved.add(i);
      s.x = b.x;
      s.size = Number.isFinite(s.size) ? s.size + 0.1 * (b.size - s.size) : b.size;
      s.seen = t;
    });
    if (this.locked) this.watchPairs(t, bodies, got, moved);
    this.learnLooks(bodies, got);
    return { got, sure: this.slots.map((s, i) => s.sure && !this.inDoubt(i)), moved: [...moved] };
  }

  inDoubt(i) { return [...this.close.values()].some((p) => p.hidden && (p.i === i || p.j === i)); }

  // Before the session is running, athletes are simply numbered from left to right.
  arrange(bodies, width) {
    const order = bodies.map((b, k) => k).sort((a, b) => bodies[a].x - bodies[b].x).slice(0, this.n);
    if (order.length === this.n) return order;
    // Someone is missing: keep the order, and put each body as near its section as possible.
    let best = null;
    for (const p of pairings(this.n, order.length)) {
      const used = p.filter((b) => b >= 0);
      if (used.length !== order.length || used.some((b, k) => k && b < used[k - 1])) continue;
      const cost = p.reduce((c, b, i) => (b < 0 ? c : c + Math.abs(bodies[order[b]].x / width - (i + 0.5) / this.n)), 0);
      if (!best || cost < best.cost) best = { cost, p };
    }
    return best ? best.p.map((b) => (b < 0 ? -1 : order[b])) : new Array(this.n).fill(-1);
  }

  match(t, bodies) {
    // First the athletes seen a moment ago, by position; then whoever is left goes to
    // those who have been away.
    const got = new Array(this.n).fill(-1);
    const here = [], away = [];
    this.slots.forEach((s, i) => (t - s.seen < 0.4 ? here : away).push(i));
    const cost = (i, b) => {
      const s = this.slots[i], dt = t - s.seen;
      const gap = Math.abs(b.x - (s.x + s.vx * Math.min(dt, 0.25))) / Math.max(s.size, 0.05);
      if (gap > 0.5 + 3 * dt) return Infinity;
      const look = this.inDoubt(i) ? lookGap(s.look, b.look) : NaN;
      return (gap / 0.15) ** 2 + (Number.isFinite(look) ? Math.min(9, look * look) * 0.5 : 0) + (Math.log(b.size / s.size) / 0.3) ** 2;
    };
    let best = null;
    for (const p of pairings(here.length, bodies.length)) {
      const c = p.reduce((sum, b, k) => sum + (b < 0 ? 60 : cost(here[k], bodies[b])), 0);
      if (!best || c < best.c) best = { c, p };
    }
    best?.p.forEach((b, k) => { got[here[k]] = b; });
    const free = bodies.map((_, b) => b).filter((b) => !got.includes(b));
    for (const b of free) {
      const waiting = away.filter((i) => got[i] < 0);
      if (!waiting.length) break;
      const i = this.returned(t, bodies[b], waiting);
      if (i >= 0) got[i] = b;
    }
    return got;
  }

  // Which of the missing athletes is this?
  returned(t, body, waiting) {
    // A body right beside one that is being tracked is more likely a double of it.
    if (this.slots.some((s, i) => !waiting.includes(i) && t - s.seen < 0.1 && Math.abs(s.x - body.x) < 0.25 * s.size)) return -1;
    const never = waiting.filter((i) => !Number.isFinite(this.slots[i].seen));
    const ranked = waiting.filter((i) => !never.includes(i)).map((i) => {
      const s = this.slots[i], look = lookGap(s.look, body.look), gap = Math.abs(body.x - s.x) / s.size;
      return { i, look, gap, near: t - s.seen < RETURN_S && gap < 0.6, score: (Number.isFinite(look) ? look : 1.5) + 0.3 * Math.min(gap, 5) };
    }).sort((a, b) => a.score - b.score);
    if (!ranked.length) { const i = never[0]; this.slots[i].sure = true; return i; }
    const [first, second] = ranked, s = this.slots[first.i];
    if (never.length && first.look > 2 * DISTINCT) { const i = never[0]; this.slots[i].sure = true; return i; } // someone new
    const matches = first.look < DISTINCT, rival = second && !(second.look > first.look + 1.5 * DISTINCT);
    // Sure when the clothes fit and nobody else who is missing could be meant, or when they
    // were only out of sight for a moment and are where they were.
    const certain = (matches && !rival) || (first.near && !rival && !(first.look > DISTINCT));
    if (certain) s.returning = null; else s.returning = { looks: [], tries: 0 };
    s.sure = s.sure && certain;
    return first.i;
  }

  // Two people close together: whoever is in front hides the other, and the model may hand
  // one's skeleton to the other. When they separate, their colours say who is who.
  watchPairs(t, bodies, got, moved) {
    const S = this.slots;
    for (let i = 0; i < this.n; i++) for (let j = i + 1; j < this.n; j++) {
      const key = `${i}${j}`, pair = this.close.get(key);
      const size = Math.max(S[i].size, S[j].size), gap = Math.abs(S[i].x - S[j].x) / size;
      if (!Number.isFinite(gap)) continue;
      const seen = got[i] >= 0 && got[j] >= 0;
      const recent = t - S[i].seen < 0.4 || t - S[j].seen < 0.4;
      if (gap < NEAR && recent) {
        if (!pair) this.close.set(key, { i, j, least: gap, hidden: false, order: Math.sign((S[i].x - S[i].vx * 0.2) - (S[j].x - S[j].vx * 0.2)), keep: 0, swap: 0, n: 0 });
        else { pair.least = Math.min(pair.least, gap); pair.keep = pair.swap = pair.n = 0; }
        const p = this.close.get(key);
        if (gap < CROSSED || (!seen && gap < 0.38)) p.hidden = true;
      } else if (pair && seen && gap > APART) {
        if (!pair.hidden) { this.close.delete(key); continue; }
        const [a, b] = [bodies[got[i]].look, bodies[got[j]].look];
        const told = lookGap(S[i].look, S[j].look) > DISTINCT;
        if (told && a && b) {
          pair.keep += lookGap(S[i].look, a) + lookGap(S[j].look, b);
          pair.swap += lookGap(S[i].look, b) + lookGap(S[j].look, a);
          pair.n += 1;
        }
        pair.apart ??= t;
        if (pair.n >= LOOKS_NEEDED && Math.abs(pair.keep - pair.swap) / pair.n > DISTINCT) {
          if (pair.swap < pair.keep) {
            for (const k of ['x', 'vx', 'size', 'seen']) [S[i][k], S[j][k]] = [S[j][k], S[i][k]];
            [got[i], got[j]] = [got[j], got[i]];
            moved.add(i); moved.add(j);
          }
          S[i].sure = S[j].sure = true;
          this.close.delete(key);
        } else if (t - pair.apart > 1.5) { // dressed alike, or no colours to go by
          S[i].sure = S[j].sure = false;
          this.close.delete(key);
        }
      } else if (pair) pair.apart = undefined;
    }
  }

  // Remember what each athlete wears, only while there is no doubt who they are.
  learnLooks(bodies, got) {
    this.slots.forEach((s, i) => {
      const look = bodies[got[i]]?.look;
      if (!look) return;
      if (s.returning) { // back after a while: decide once enough colours have been seen
        const r = s.returning;
        r.looks.push(lookGap(s.look, look));
        if (r.looks.length >= LOOKS_NEEDED) {
          const mid = [...r.looks].sort((a, b) => a - b)[r.looks.length >> 1];
          const others = this.slots.some((o, k) => k !== i && lookGap(o.look, s.look) < DISTINCT);
          if (mid < DISTINCT && !others) s.sure = true;
          s.returning = null;
        }
        return;
      }
      if (!s.sure || [...this.close.values()].some((p) => p.i === i || p.j === i)) return;
      if (!s.look) { s.look = [...look]; s.looks = 1; return; }
      s.looks += 1;
      const k = Math.max(0.03, 1 / s.looks);
      s.look = s.look.map((v, d) => v + k * (look[d] - v));
    });
  }
}
