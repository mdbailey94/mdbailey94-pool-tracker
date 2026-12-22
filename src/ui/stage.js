// The camera picture and what is drawn on it.

import { $ } from './dom.js';
import { POSE_CONNECTIONS } from '../pose.js';

export const camera = $('#camera');
export const video = $('#video');
const stage = $('#stage'), overlay = $('#overlay'), ctx = overlay.getContext('2d');
const COLORS = ['#ffd400', '#3fa9ff', '#ff7fa8'];

function fit() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  overlay.width = Math.max(1, Math.round(stage.clientWidth * dpr));
  overlay.height = Math.max(1, Math.round(stage.clientHeight * dpr));
}
new ResizeObserver(fit).observe(stage);

export function openStage(name) {
  document.body.classList.add('on-camera');
  $('#page').innerHTML = '';
  camera.hidden = false;
  setStage(name);
}
export function setStage(name) { camera.dataset.stage = name; camera.dataset.state = ''; requestAnimationFrame(fit); }
export function closeStage() {
  document.body.classList.remove('on-camera');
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
  $('#camera-wait').hidden = !text;
  $('#camera-wait-text').textContent = text;
  $('#camera-wait-bar').style.transform = `scaleX(${done == null ? 0.06 : Math.max(0.06, done)})`;
}

const LEGS = POSE_CONNECTIONS.filter(([a, b]) => a >= 23 && b >= 23);

// slots: Engine.slots. ready: per athlete, or null to leave out the marks on the floor.
// spots: where to stand for athletes who are not in view yet, as fractions across.
export function draw(slots, ready, mirrored) {
  const W = overlay.width, H = overlay.height, unit = H / 100;
  ctx.clearRect(0, 0, W, H);
  ctx.lineCap = ctx.lineJoin = 'round';
  slots.forEach((slot, i) => {
    const P = slot.body?.raw, color = ready?.[i] ? '#0a9e50' : COLORS[i];
    if (ready) { // the mark on the floor: under the athlete's feet, or where they should stand
      let x = (i + 0.5) / slots.length, y = 0.88;
      if (mirrored) x = 1 - x;
      if (P) { x = (P[31].x + P[32].x + P[29].x + P[30].x) / 4; y = Math.min(0.97, Math.max(P[29].y, P[30].y, P[31].y, P[32].y)); }
      ctx.beginPath();
      ctx.ellipse(x * W, y * H, Math.min(0.13, 0.3 / slots.length) * W, 3.6 * unit, 0, 0, Math.PI * 2);
      ctx.globalAlpha = P ? 0.45 : 0.3;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.1 * unit;
      ctx.strokeStyle = color;
      ctx.stroke();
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
