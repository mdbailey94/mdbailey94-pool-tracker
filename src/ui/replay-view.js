// Shows a saved replay: one still for a tile, or a player.

import { calm } from './motion.js';
import { loadClip } from '../clips.js';

const decoded = new Map(); // the few replays being looked at, by jump

async function open(id) {
  if (!decoded.has(id)) {
    decoded.set(id, (async () => {
      const clip = await loadClip(id);
      if (!clip?.blob) return null;
      const url = URL.createObjectURL(clip.blob), image = new Image();
      image.src = url;
      try { await image.decode(); } catch { return null; } finally { URL.revokeObjectURL(url); }
      return { ...clip, image };
    })());
    if (decoded.size > 40) decoded.delete(decoded.keys().next().value);
  }
  const clip = await decoded.get(id);
  if (!clip) decoded.delete(id); // it may still be on its way
  return clip;
}
export const forgetClips = () => decoded.clear();

// at: which still, from 0; between two of them the picture blends from one into the next.
function frame(canvas, clip, at) {
  if (canvas.width !== clip.w) Object.assign(canvas, { width: clip.w, height: clip.h });
  const g = canvas.getContext('2d'), i = Math.floor(at), p = at - i;
  g.setTransform(clip.mirrored ? -1 : 1, 0, 0, 1, clip.mirrored ? clip.w : 0, 0);
  const paint = (k, alpha) => {
    g.globalAlpha = alpha;
    g.drawImage(clip.image, (k % clip.cols) * clip.w, Math.floor(k / clip.cols) * clip.h, clip.w, clip.h, 0, 0, clip.w, clip.h);
  };
  paint(i, 1);
  // Quicker in the middle: less time with both to be seen.
  if (p > 0.02 && i + 1 < clip.times.length) paint(i + 1, p * p * (3 - 2 * p));
  g.globalAlpha = 1;
}

// The top of the jump. Returns whether there was a picture.
export async function still(canvas, id) {
  const clip = await open(id);
  if (!clip) return false;
  const top = clip.flight / 2;
  frame(canvas, clip, clip.times.reduce((b, t, i) => (Math.abs(t - top) < Math.abs(clip.times[b] - top) ? i : b), 0));
  return true;
}

// Plays at a third of real speed, over and over; dragging the slider takes over.
export async function player(canvas, slider, id) {
  const clip = await open(id);
  if (!clip) return false;
  const { times } = clip, last = times.length - 1, span = times[last] - times[0];
  const show = (i) => { frame(canvas, clip, i); slider.style.setProperty('--at', i / last); };
  Object.assign(slider, { max: last, step: 'any' });
  let held = calm();
  slider.oninput = () => { held = true; show(Number(slider.value)); };
  // Let go between two stills, it settles on the nearer one: a sharp picture to look at.
  slider.onchange = () => { slider.value = Math.round(Number(slider.value)); show(Number(slider.value)); };
  slider.value = held ? Math.round(last / 2) : 0;
  show(Number(slider.value));
  const from = performance.now();
  const tick = (now) => {
    if (!canvas.isConnected || held) return;
    const at = times[0] + Math.min(span, (Math.max(0, now - from) / 3000) % (span + 0.25)); // rests on the last still
    let i = 0;
    while (i < last - 1 && times[i + 1] <= at) i += 1;
    const where = Math.min(last, i + (at - times[i]) / (times[i + 1] - times[i]));
    slider.value = where;
    show(where);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return true;
}
