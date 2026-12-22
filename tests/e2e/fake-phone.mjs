// A phone for the end-to-end tests. The real app runs untouched in a real browser; only
// what lies outside it is replaced: the camera (a drawn picture of simulated athletes), the
// pose model's file (answers with the simulated landmarks) and the tilt sensor.

import { scene } from '../support/scene.mjs';
import { makeScene } from '../support/scenarios.mjs';

export const IPHONE = { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true };
export const IPHONE_UPRIGHT = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

export function simulate(name, { seed = 1, fps = 30, noise = 0.005, ...opts } = {}) {
  const s = scene({ ...makeScene(name, { seed, fps, noise }), ...opts });
  const r = (v) => Number(v.toFixed(4));
  return { ...s, frames: s.frames.map((f) => ({ t: r(f.t), poses: f.poses.map((P) => P.map((p) => [r(p.x), r(p.y), r(p.visibility)])), who: f.who, kit: f.who })) }; // kit: whose clothes each body is drawn in
}

// Stands in for vendor/mediapipe/vision_bundle.mjs.
const FAKE_MODEL = `
export const FilesetResolver = { forVisionTasks: async () => ({}) };
export class PoseLandmarker {
  static async createFromOptions() { return new PoseLandmarker(); }
  setOptions() {}
  close() {}
  detectForVideo(video, ts, done) {
    if (window.__breakModel) this.broken = true; // for good, as when the graphics context is lost
    window.__breakModel = false;
    if (this.broken) throw new Error('context lost');
    const S = window.__scene;
    let poses = [];
    if (S) {
      if (ts < 1) { done?.({ landmarks: [] }); return { landmarks: [] }; } // the app's practice run
      S.t0 ??= ts;
      S.now ??= performance.now();
      const t = (ts - S.t0) / 1000;
      while (S.k < S.frames.length - 1 && S.frames[S.k + 1].t <= t) S.k += 1;
      // Between two frames of the scene the body is where the line between them passes.
      const a = S.frames[S.k], b = S.frames[S.k + 1], w = b ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
      if (t <= S.frames.at(-1).t) poses = a.poses.map((P, i) => {
        const j = b ? b.who.indexOf(a.who[i]) : -1, Q = j >= 0 && a.who[i] >= 0 ? b.poses[j] : P;
        return P.map((p, n) => ({ x: p[0] + w * (Q[n][0] - p[0]), y: p[1] + w * (Q[n][1] - p[1]), z: 0, visibility: p[2] }));
      });
    }
    const result = { landmarks: poses, worldLandmarks: [], close() {} };
    if (done) done(result);
    return result;
  }
}`;

function inPage({ fps, aspect }) {
  // The camera: a canvas with the athletes drawn where the scene has them.
  const W = aspect >= 1 ? 1280 : 720, H = Math.round(W / aspect);
  const kit = [['#c62828', '#1b1b1b'], ['#1e4fbf', '#20304f'], ['#e8e8e8', '#555']];
  navigator.mediaDevices.getUserMedia = async () => {
    if (window.__noCamera) throw new DOMException('no', window.__noCamera);
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = W;
    c.height = H;
    const limb = (P, ids, w, color) => {
      g.strokeStyle = color; g.lineWidth = w; g.lineCap = g.lineJoin = 'round';
      g.beginPath(); ids.forEach((i, n) => g[n ? 'lineTo' : 'moveTo'](P[i][0] * W, P[i][1] * H)); g.stroke();
    };
    const paint = () => {
      const S = window.__scene;
      g.fillStyle = '#a9b4bf'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#c99c62'; g.fillRect(0, H * 0.78, W, H);
      if (!S) return;
      const t = S.now ? (performance.now() - S.now) / 1000 : 0;
      let k = Math.max(0, S.k - 2);
      while (k < S.frames.length - 1 && S.frames[k + 1].t <= t) k += 1;
      const f = S.frames[k];
      f.poses.forEach((P, i) => {
        const [top, legs] = kit[Math.max(0, f.kit[i]) % 3], u = Math.hypot((P[11][0] - P[23][0]) * W, (P[11][1] - P[23][1]) * H);
        limb(P, [23, 25, 27, 31], u * 0.24, legs); limb(P, [24, 26, 28, 32], u * 0.24, legs);
        limb(P, [11, 12, 24, 23, 11], u * 0.3, top); limb(P, [11, 13, 15], u * 0.15, '#8d5a3b'); limb(P, [12, 14, 16], u * 0.15, '#8d5a3b');
        g.fillStyle = '#8d5a3b'; g.beginPath(); g.arc(P[0][0] * W, P[0][1] * H, u * 0.24, 0, 7); g.fill();
      });
    };
    paint();
    const timer = setInterval(paint, 1000 / fps);
    const stream = c.captureStream(fps), [track] = stream.getVideoTracks(), stop = track.stop.bind(track), settings = track.getSettings.bind(track);
    track.stop = () => { clearInterval(timer); stop(); };
    track.getSettings = () => ({ ...settings(), frameRate: fps });
    return stream;
  };
}

// Opens the app. scene: from simulate(); null: an empty room.
export async function openApp(browser, url, { sim = null, device = IPHONE, fps = 30, tilt = 14, storage = {}, scale = 1, serviceWorkers = 'block', context: extra = {} } = {}) {
  const context = await browser.newContext({ ...device, deviceScaleFactor: scale, serviceWorkers, ...extra });
  await context.route('**/vendor/mediapipe/vision_bundle.mjs', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_MODEL }));
  await context.addInitScript(inPage, { fps, aspect: sim?.aspect ?? 16 / 9 });
  if (sim) await context.addInitScript((s) => { window.__scene = { frames: s, k: 0 }; }, sim.frames);
  await context.addInitScript((items) => { for (const [k, v] of Object.entries(items)) if (localStorage.getItem(k) === null) localStorage.setItem(k, JSON.stringify(v)); }, storage);
  const page = await context.newPage(), problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await page.goto(url);
  if (tilt != null) await setTilt(page, tilt);
  return { page, context, problems };
}

// The propped phone: lying on its side, screen towards the athletes, leaning back.
export const setTilt = (page, degrees) => page.evaluate((lean) => {
  clearInterval(window.__tilt);
  window.__tilt = setInterval(() => window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: 0, beta: 0, gamma: -(90 - lean) })), 50);
}, degrees);
