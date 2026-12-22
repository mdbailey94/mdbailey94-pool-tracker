// Short replays. The last few seconds of the picture are kept as small stills on one
// canvas; when a jump is counted, the stills around it are cut down to that athlete and
// saved as one JPEG sheet. Nothing is recorded in between and nothing leaves the phone.

const LONG = 480; // px, long side of a still
const FPS = 20;
const SECONDS = 2.6;
const BEFORE = 0.45, AFTER = 0.3; // s shown around the flight
const CELL = { w: 180, h: 240 }; // px, one frame of a saved replay
const COLS = 6;

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// The part of the picture to keep: the athlete's box with some air around it, at the
// replay's shape, inside the picture. box in fractions of the picture; w, h in pixels.
export function cropFor(box, w, h, shape = CELL.w / CELL.h) {
  const cx = ((box.x0 + box.x1) / 2) * w, x = (box.x1 - box.x0) * w * 1.15, y = (box.y1 - box.y0) * h * 1.12;
  const ch = Math.min(h, w / shape, Math.max(y, x / shape)), cw = ch * shape;
  const cy = ((box.y0 + box.y1) / 2) * h;
  const clamp = (v, max) => Math.max(0, Math.min(max, v));
  return { x: clamp(cx - cw / 2, w - cw), y: clamp(cy - ch / 2, h - ch), w: cw, h: ch };
}

// stills: [{ source, x, y, w, h, t }]. Returns { blob, times, cols, w, h, mirrored }.
async function sheet(stills, box, jump, mirrored) {
  if (!stills.length || !box) return null;
  const rows = Math.ceil(stills.length / COLS), out = canvasOf(COLS * CELL.w, rows * CELL.h), g = out.getContext('2d');
  stills.forEach((s, i) => {
    const c = cropFor(box, s.w, s.h);
    g.drawImage(s.source, s.x + c.x, s.y + c.y, c.w, c.h, (i % COLS) * CELL.w, Math.floor(i / COLS) * CELL.h, CELL.w, CELL.h);
  });
  const blob = await new Promise((ok) => { out.toBlob(ok, 'image/jpeg', 0.72); });
  out.width = 0; // frees the memory straight away on iPhones
  return blob && { blob, times: stills.map((s) => s.t - jump.takeoffT), flight: jump.landingT - jump.takeoffT, cols: COLS, w: CELL.w, h: CELL.h, mirrored };
}

export class ReplayBuffer {
  constructor() { this.n = Math.ceil(FPS * SECONDS); this.every = 1 / FPS; this.cost = 0; this.clear(); }

  clear() { this.stills = []; this.next = 0; this.last = -Infinity; }

  // Called for every frame; keeps about 20 a second, or 10 where drawing them is slow: the
  // measuring comes first.
  add(video, t) {
    if (t - this.last < this.every - 0.004) return;
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return;
    const k = LONG / Math.max(vw, vh), w = Math.round(vw * k), h = Math.round(vh * k);
    if (!this.canvas || this.w !== w || this.h !== h) {
      Object.assign(this, { w, h, across: Math.floor(3840 / w) });
      this.canvas = canvasOf(this.across * w, Math.ceil(this.n / this.across) * h);
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.clear();
    }
    const i = this.next, x = (i % this.across) * w, y = Math.floor(i / this.across) * h;
    const began = performance.now();
    this.ctx.drawImage(video, x, y, w, h);
    // Averaged over a second or so, and one long pause counts for little.
    this.cost += 0.05 * (Math.min(15, performance.now() - began) - this.cost);
    if (this.cost > 5) this.every = 2 / FPS; else if (this.cost < 3) this.every = 1 / FPS;
    this.stills[i] = { source: this.canvas, x, y, w, h, t };
    this.next = (i + 1) % this.n;
    this.last = t;
  }

  cut(jump, box, mirrored) {
    const stills = this.stills.filter((s) => s && s.t >= jump.takeoffT - BEFORE && s.t <= jump.landingT + AFTER).sort((a, b) => a.t - b.t);
    return sheet(stills, box, jump, mirrored);
  }
}

export const WINDOW = { before: BEFORE, after: AFTER };

// The same, from a recorded video: goes back to each moment. rate: how slowed it is.
export async function cutFromVideo(source, jump, box, rate = 1) {
  const v = source.video, stills = [];
  const k = LONG / Math.max(v.videoWidth, v.videoHeight), w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
  for (let t = Math.max(0, jump.takeoffT - BEFORE); t <= jump.landingT + AFTER; t += 1 / 15) {
    if (t * rate > v.duration) break;
    await source.seek(t * rate);
    const still = canvasOf(w, h);
    still.getContext('2d').drawImage(v, 0, 0, w, h);
    stills.push({ source: still, x: 0, y: 0, w, h, t });
  }
  const out = await sheet(stills, box, jump, false);
  stills.forEach((s) => { s.source.width = 0; });
  return out;
}
