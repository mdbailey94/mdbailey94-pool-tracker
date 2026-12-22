// The measuring core, shared by the live camera, recorded videos and the test bench:
// bodies in, jumps out. Pure: no DOM.
//
//   const engine = new Engine({ athletes: 3, aspect: 16 / 9 });
//   const { slots, jumps } = engine.frame({ t, poses, looks, tilt, roll });
//
// Every athlete has their own detector, so nothing one of them does can hold up another.

import { JumpWatcher, analyseLanes } from './jump.js';
import { Identity } from './identity.js';
import { legSample } from './pose.js';
import { LONG_VIEW, estimateTilt, focalLength, levelPose } from './level.js';

export const MAX_ATHLETES = 3;
const NO_BODY = { footL: NaN, footR: NaN, hipY: NaN, bodyLen: NaN, visible: false };
const MIN_HEIGHT = 0.1; // m; lower hops are people settling their feet, not test jumps
const PATH_S = 3; // how long to remember where each body was, for cutting out its replay
const TOGETHER_S = 0.6; // everyone in view for this long, then they are numbered

const hips = (P) => ({ x: (P[23].x + P[24].x) / 2, y: (P[23].y + P[24].y) / 2 });
const shoulders = (P) => ({ x: (P[11].x + P[12].x) / 2, y: (P[11].y + P[12].y) / 2 });

// How long the body is in the picture: trunk plus the better-seen leg, bent or not.
function bodySize(P) {
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const leg = (h, k, a) => d(P[h], P[k]) + d(P[k], P[a]);
  return d(hips(P), shoulders(P)) + Math.max(leg(23, 25, 27), leg(24, 26, 28));
}

function extent(P) {
  const x = P.map((p) => p.x), y = P.map((p) => p.y);
  return { x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) };
}

// The model sometimes reports one person twice.
function withoutDoubles(bodies) {
  const seen = (b) => b.raw.slice(23).reduce((n, p) => n + p.visibility, 0);
  const kept = [];
  for (const b of [...bodies].sort((a, c) => seen(c) - seen(a))) {
    const double = kept.some((k) => {
      const h = hips(b.P), g = hips(k.P), s = shoulders(b.P), r = shoulders(k.P);
      return Math.hypot(h.x - g.x, h.y - g.y) < 0.08 * k.size && Math.hypot(s.x - r.x, s.y - r.y) < 0.12 * k.size;
    });
    if (!double) kept.push(b);
  }
  return kept;
}

export class Engine {
  // mirrored: the picture is shown as a mirror (front camera), so left and right swap.
  // recording: only collect; analyse() measures everything at the end, with hindsight.
  // lockWhenSeen: number the athletes as soon as they have all been in view for a moment.
  constructor({ athletes = 1, aspect = 1, mirrored = false, longView = LONG_VIEW.standard, recording = false, lockWhenSeen = recording, detector = {} } = {}) {
    Object.assign(this, { n: athletes, aspect, mirrored, longView, recording, lockWhenSeen });
    this.identity = new Identity(athletes);
    this.slots = Array.from({ length: athletes }, () => ({ detector: new JumpWatcher(detector), body: null, sample: NO_BODY, status: 'no-person', sure: true, unsureAt: -Infinity, rec: [], path: [] }));
    this.tilt = null; // last known lean, from the sensor or worked out from the athletes
    this.togetherSince = null;
    this.lean = [];
  }

  get wantsLooks() { return this.identity.wantsLooks; }
  get locked() { return this.identity.locked; }
  lock() { if (!this.identity.locked) this.identity.lock(); }

  // poses: bodies in this frame (33 landmarks each); looks: clothing colours per body, or
  // null; tilt and roll: how the phone is leaning, in degrees, when the sensor knows.
  frame({ t, poses, looks = null, tilt = null, roll = 0 }) {
    const focal = focalLength(this.aspect, this.longView);
    const lean = Number.isFinite(tilt) ? tilt : this.guessTilt(poses, focal);
    this.tilt = lean;
    this.roll = roll;
    const bodies = withoutDoubles(poses.map((raw, k) => {
      const P = levelPose(raw, { aspect: this.aspect, tilt: lean, roll, focal });
      const across = hips(raw).x;
      return { raw, P, k, size: bodySize(P), x: (this.mirrored ? 1 - across : across) * this.aspect, look: looks?.[k] || null };
    }).filter((b) => b.size > 0.05));

    const { got, sure, moved } = this.identity.update(t, bodies, this.aspect);
    if (!this.identity.locked && this.lockWhenSeen) this.lockWhenTogether(t, got);

    const jumps = [];
    this.slots.forEach((slot, i) => {
      const body = bodies[got[i]] || null;
      slot.body = body;
      slot.sample = body ? legSample(body.P, 1, body.raw) : NO_BODY;
      slot.sure = sure[i];
      if (!sure[i]) slot.unsureAt = t;
      if (body) slot.path.push({ t, ...extent(body.raw) });
      while (!this.recording && slot.path.length && slot.path[0].t < t - PATH_S) slot.path.shift();
      if (this.recording) { slot.rec.push({ raw: body?.raw || null, t, sure: sure[i] }); return; }
      if (moved.includes(i)) slot.detector.reset(); // someone else now: learn their ground level afresh
      const { status, jump } = slot.detector.push({ ...slot.sample, t });
      slot.status = status;
      const found = jump && this.report(jump, i, slot.unsureAt > jump.takeoffT - 0.5);
      if (found) jumps.push(found);
    });
    if (jumps.length) this.lock();
    return { slots: this.slots, jumps };
  }

  // The jump as it is counted, or null when it should not be.
  report(jump, athlete, doubt) {
    if (jump.heightM < MIN_HEIGHT) return null;
    if (!doubt) return { ...jump, athlete };
    // While one athlete hides another, the model's skeleton can leap from one to the other.
    if (jump.flags.some((f) => f.code === 'free-fall' || f.code === 'unsteady')) return null;
    return { ...jump, athlete, confidence: jump.confidence === 'high' ? 'medium' : jump.confidence, flags: [IDENTITY_FLAG, ...jump.flags] };
  }

  // A jump that has landed but was still being confirmed when the session was ended.
  flush() {
    return this.slots.map((s, i) => { const j = s.detector.flush(); return j && this.report(j, i, s.unsureAt > j.takeoffT - 0.5); }).filter(Boolean);
  }

  // Recording: measure every athlete's whole track. Returns { rate, jumps }.
  analyse() {
    // The lean is taken from the whole clip before anything is measured.
    const focal = focalLength(this.aspect, this.longView), aspect = this.aspect;
    const { rate, lanes } = analyseLanes(this.slots.map((s) => s.rec.map(({ raw, t }) => (
      { ...(raw ? legSample(levelPose(raw, { aspect, tilt: this.tilt, focal, roll: this.roll }), 1, raw) : NO_BODY), t }))));
    const jumps = lanes.flatMap((found, i) => found.map((j) => {
      const doubt = this.slots[i].rec.some((s) => !s.sure && s.t / rate > j.takeoffT - 0.5 && s.t / rate < j.landingT + 0.2);
      return this.report(j, i, doubt);
    })).filter(Boolean).sort((a, b) => a.takeoffT - b.takeoffT);
    return { rate, jumps };
  }

  // Where an athlete was in the picture (fractions of it) between two moments, as one box.
  box(athlete, from, to) {
    const p = this.slots[athlete].path.filter((q) => q.t >= from && q.t <= to);
    if (!p.length) return null;
    const lo = (k) => Math.min(...p.map((q) => q[k])), hi = (k) => Math.max(...p.map((q) => q[k]));
    return { x0: lo('x0'), x1: hi('x1'), y0: lo('y0'), y1: hi('y1') };
  }

  lockWhenTogether(t, got) {
    if (got.some((b) => b < 0)) { this.togetherSince = null; return; }
    this.togetherSince ??= t;
    if (t - this.togetherSince >= TOGETHER_S) this.lock();
  }

  // No sensor: take the middle of many estimates from the athletes' proportions.
  guessTilt(poses, focal) {
    if (this.lean.length < 60 && poses.length === this.n) {
      this.lean.push(estimateTilt(poses, { aspect: this.aspect, focal }));
      const s = [...this.lean].sort((a, b) => a - b);
      this.leanGuess = s[s.length >> 1];
    }
    return this.leanGuess ?? 10;
  }
}

export const IDENTITY_FLAG = { code: 'identity', text: 'Athletes crossed or left the picture, so check who made this jump' };
