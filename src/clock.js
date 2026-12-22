// Frame times. A jump's height comes from the time between frames, and browsers offer
// several clocks for them: when the camera took the frame, when it will be shown, when the
// page heard about it. Which exist, and which are steady, differs from phone to phone, so
// this listens to all of them for a moment and keeps the steadiest. Pure: no DOM.

const LISTEN = 45; // frames compared before choosing

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// A camera's frames are evenly spaced, though some are skipped. Returns the spacing (s) and
// how far, typically, a time strays from an even grid (s).
export function steadiness(times) {
  const gaps = times.slice(1).map((t, i) => t - times[i]).filter((d) => d > 0);
  if (gaps.length < 8) return { interval: NaN, jitter: Infinity };
  // Skipped frames make some gaps two or three frames long: the short half shows one frame.
  const short = [...gaps].sort((a, b) => a - b).slice(0, Math.ceil(gaps.length / 2));
  let interval = median(short);
  for (let k = 0; k < 3; k++) {
    const each = gaps.map((d) => [d, Math.max(1, Math.round(d / interval))]).filter(([, n]) => n <= 4);
    if (!each.length) break;
    interval = each.reduce((s, [d]) => s + d, 0) / each.reduce((s, [, n]) => s + n, 0);
  }
  const off = gaps.map((d) => d - Math.max(1, Math.round(d / interval)) * interval);
  return { interval, jitter: Math.sqrt(off.reduce((s, e) => s + e * e, 0) / off.length / 2) };
}

// Frames a second of a recorded clip, from the times of its first frames, or null when there
// are too few. Some formats store whole milliseconds, so the answer is moved to the usual
// rate it is closest to.
export function frameRate(times) {
  const { interval } = steadiness(times);
  if (!(interval > 0)) return null;
  const fps = 1 / interval, usual = [24, 25, 30, 48, 50, 60, 90, 100, 120, 240].find((r) => Math.abs(fps / r - 1) < 0.02);
  return usual ?? Math.round(fps);
}

export class FrameClock {
  constructor() { this.reset(); }

  reset() {
    this.name = null; // chosen clock
    this.shift = 0;
    this.heard = [];
    this.jitter = NaN;
    this.recent = []; // times handed out over the last two seconds
    this.last = -Infinity;
  }

  // clocks: { name: seconds }, best guess first. Returns this frame's time, or null for a
  // frame already seen.
  tick(clocks) {
    const names = Object.keys(clocks).filter((k) => Number.isFinite(clocks[k]));
    const name = this.name && names.includes(this.name) ? this.name : names[0];
    let t = clocks[name] + (name === this.name ? this.shift : 0);
    if (!this.name) {
      this.heard.push(clocks);
      if (this.heard.length >= LISTEN) { this.choose(name, clocks); t = clocks[this.name] + this.shift; }
    }
    if (!(t > this.last)) return null;
    this.last = t;
    this.recent.push(t);
    while (this.recent[0] < t - 2) this.recent.shift();
    return t;
  }

  choose(current, now) {
    const seconds = this.heard.at(-1)[current] - this.heard[0][current];
    let best = null;
    for (const name of Object.keys(now)) {
      const times = this.heard.map((h) => h[name]);
      if (!times.every(Number.isFinite)) continue;
      const pace = (times.at(-1) - times[0]) / seconds; // a clock must run at real speed
      const { jitter } = steadiness(times);
      // Only a clear gain is worth changing for.
      if (Math.abs(pace - 1) < 0.03 && (!best || jitter < best.jitter * (best.name === current ? 0.7 : 1))) best = { name, jitter };
    }
    this.name = best?.name ?? current;
    this.jitter = best?.jitter ?? NaN;
    this.shift = now[current] - now[this.name]; // carry on from the same moment
    this.heard = [];
  }

  // Frames measured per second over the last two seconds: what the app really achieved.
  get fps() {
    const r = this.recent;
    return r.length > 5 ? (r.length - 1) / (r.at(-1) - r[0]) : NaN;
  }
}
