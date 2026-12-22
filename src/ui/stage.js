// The camera picture and what is drawn on it.

import { $ } from './dom.js';
import { paintAthlete } from './art.js';
import { fadeAway, leavePage, play } from './motion.js';
import { POSE_CONNECTIONS } from '../pose.js';

export const camera = $('#camera');
export const video = $('#video');
const stage = $('#stage'), overlay = $('#overlay'), ctx = overlay.getContext('2d');
const themeColor = $('meta[name="theme-color"]'); // the strip around the phone's clock
const COLORS = ['#ffd400', '#3fa9ff', '#ff7fa8'];

function fit() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  overlay.width = Math.max(1, Math.round(stage.clientWidth * dpr));
  overlay.height = Math.max(1, Math.round(stage.clientHeight * dpr));
}
new ResizeObserver(fit).observe(stage);
video.addEventListener('loadeddata', () => play(video, { opacity: [0, 1] }, { duration: 360, easing: 'ease-out' }));

export function openStage(name) {
  leavePage(); // first, while it still has its scroll position
  document.body.classList.add('on-camera');
  themeColor.content = '#000000';
  camera.hidden = false;
  marks.length = 0;
  setStage(name);
  play($('.camera-bar'), { transform: ['translateY(100%)', 'none'] }, { duration: 460 });
}
export function setStage(name) { camera.dataset.stage = name; camera.dataset.state = ''; requestAnimationFrame(fit); }
export function closeStage() {
  document.body.classList.remove('on-camera');
  themeColor.content = '#ffffff';
  camera.hidden = true;
  wait('');
  ctx.clearRect(0, 0, overlay.width, overlay.height);
}
export function shapeStage(aspect, mirrored) {
  stage.style.setProperty('--aspect', aspect.toFixed(4));
  camera.style.setProperty('--shape', aspect.toFixed(4));
  stage.classList.toggle('mirror', mirrored);
}

// Covers the camera while something is loading. done: 0 to 1, or null when unknown.
export function wait(text, done = null) {
  const el = $('#camera-wait');
  if (!text && !el.hidden && !camera.hidden) fadeAway(el, { opacity: [1, 0] }, { duration: 280 });
  el.hidden = !text;
  if (!text) return;
  $('#camera-wait-text').textContent = text;
  el.classList.toggle('unknown', done == null);
  $('#camera-wait-bar').style.transform = done == null ? '' : `scaleX(${Math.max(0.06, done)})`;
}

const LEGS = POSE_CONNECTIONS.filter(([a, b]) => a >= 23 && b >= 23);

const marks = []; // the marks on the floor glide after the feet: { x, y } per athlete

// slots: Engine.slots. ready: per athlete, or null to leave out the marks on the floor.
export function draw(slots, ready, mirrored) {
  const W = overlay.width, H = overlay.height, unit = H / 100;
  ctx.clearRect(0, 0, W, H);
  ctx.lineCap = ctx.lineJoin = 'round';
  slots.forEach((slot, i) => {
    const P = slot.body?.raw, color = ready?.[i] ? '#08813f' : COLORS[i];
    if (ready) { // the mark on the floor: under the athlete's feet, or where they should stand
      let x = (i + 0.5) / slots.length, y = 0.88;
      if (mirrored) x = 1 - x;
      if (P) { x = (P[31].x + P[32].x + P[29].x + P[30].x) / 4; y = Math.min(0.97, Math.max(P[29].y, P[30].y, P[31].y, P[32].y)); }
      const m = marks[i] ??= { x, y };
      m.x += 0.3 * (x - m.x);
      m.y += 0.3 * (y - m.y);
      ({ x, y } = m);
      ctx.beginPath();
      ctx.ellipse(x * W, y * H, Math.min(0.13, 0.3 / slots.length) * W, 3.6 * unit, 0, 0, Math.PI * 2);
      ctx.globalAlpha = P ? 0.45 : 0.3;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.1 * unit;
      ctx.strokeStyle = color;
      ctx.stroke();
      if (!P) { // nobody there yet: this is where, and how large in the picture
        ctx.fillStyle = color;
        paintAthlete(ctx, x * W, y * H, 0.62 * Math.min(H, 0.62 * W));
      }
    }
    if (!P) return;
    ctx.beginPath();
    for (const [a, b] of LEGS) {
      if (P[a].visibility < 0.15 || P[b].visibility < 0.15) continue;
      ctx.moveTo(P[a].x * W, P[a].y * H);
      ctx.lineTo(P[b].x * W, P[b].y * H);
    }
    ctx.strokeStyle = '#08182f';
    ctx.lineWidth = 2 * unit;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.1 * unit;
    ctx.stroke();
  });
}
