// One session: the jumps, who made them, and every change a coach can take back.
// Pure: no DOM, no storage.

import { MAX_ATHLETES } from './engine.js';

let count = 0;
export const newId = (prefix) => `${prefix}${Date.now().toString(36)}${(count++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const defaultName = (i) => `Athlete ${i + 1}`;

// What a jump reads as: the measured height plus the jump-and-reach adjustment in use.
export const shownHeight = (j) => j.heightM + (Number.isFinite(j.offsetM) ? j.offsetM : 0);

// Low-confidence jumps wait for the coach's say before they count towards a best or average.
export const needsCheck = (j) => !j.checked && (j.confidence === 'low' || (j.flags || []).includes('identity'));

// Best, average and number of jumps. A jump that needs checking counts only when there is
// nothing better, so a doubtful reading never quietly becomes someone's best.
export function summary(jumps) {
  const good = jumps.filter((j) => !needsCheck(j)), used = good.length ? good : jumps;
  if (!used.length) return { n: 0, best: null, average: NaN };
  const best = used.reduce((b, j) => (shownHeight(j) > shownHeight(b) ? j : b));
  return { n: jumps.length, best, average: used.reduce((s, j) => s + shownHeight(j), 0) / used.length };
}

const round = (v, d = 4) => (Number.isFinite(v) ? Number(v.toFixed(d)) : undefined);

export class Session {
  constructor({ id = newId('s'), startedAt = new Date().toISOString(), athletes = 1, names = [], jumps = [], fps } = {}) {
    Object.assign(this, { id, startedAt, athletes, fps });
    this.names = Array.from({ length: MAX_ATHLETES }, (_, i) => names[i] || '');
    this.jumps = jumps.map((j, i) => ({ ...j, id: j.id || `${id}-${i}`, flags: j.flags || [] }));
    this.past = [];
  }

  // From a measured jump (see Engine) to the record that is kept.
  static record(j, { at = Date.now(), offsetM = 0 } = {}) {
    return {
      id: newId('j'), at, athlete: j.athlete, confidence: j.confidence, flags: j.flags.map((f) => f.code), offsetM,
      heightM: round(j.heightM), lowM: round(j.lowM), highM: round(j.highM), flightTime: round(j.flightTime),
      flightHeightM: round(j.flightHeightM), headRiseM: round(j.headRiseM), pushOffM: round(j.pushOffM),
    };
  }

  add(jump) { this.jumps.push(jump); }
  name(i) { return this.names[i] || defaultName(i); }
  of(i) { return this.jumps.filter((j) => j.athlete === i); }
  find(id) { return this.jumps.find((j) => j.id === id); }

  // ---- changes by the coach; each can be undone. Every one returns what it did, in words.
  change(label, fn) {
    const before = { label, names: [...this.names], athletes: this.athletes, jumps: this.jumps.map((j) => ({ ...j })) };
    fn();
    this.past.push(before);
    if (this.past.length > 50) this.past.shift();
    return label;
  }

  rename(i, name) {
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (clean === this.names[i]) return null;
    return this.change(clean ? `Renamed to ${clean}` : 'Name removed', () => { this.names[i] = clean; });
  }

  move(id, athlete) {
    const j = this.find(id);
    if (!j || j.athlete === athlete) return null;
    return this.change(`Moved to ${this.name(athlete)}`, () => {
      this.jumps = this.jumps.map((k) => (k === j ? { ...j, athlete, checked: true } : k));
      this.athletes = Math.max(this.athletes, athlete + 1);
    });
  }

  keep(id) {
    return this.change('Marked as correct', () => { this.jumps = this.jumps.map((k) => (k.id === id ? { ...k, checked: true } : k)); });
  }

  remove(id) {
    return this.change('Jump deleted', () => { this.jumps = this.jumps.filter((k) => k.id !== id); });
  }

  // Takes back the latest change. Jumps counted since then are kept.
  undo() {
    const last = this.past.pop();
    if (!last) return null;
    const known = new Set(last.jumps.map((j) => j.id)), since = this.jumps.filter((j) => !known.has(j.id));
    Object.assign(this, { names: last.names, athletes: last.athletes, jumps: [...last.jumps, ...since] });
    return last.label;
  }

  toRecord() {
    const { id, startedAt, athletes, fps } = this;
    return { id, startedAt, athletes, fps: round(fps, 1), names: this.names.slice(0, athletes), jumps: this.jumps };
  }
}
