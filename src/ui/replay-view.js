// Shows a saved replay: one still for a tile, or a player.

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

function frame(canvas, clip, i) {
  if (canvas.width !== clip.w) Object.assign(canvas, { width: clip.w, height: clip.h });
  const g = canvas.getContext('2d');
  g.setTransform(clip.mirrored ? -1 : 1, 0, 0, 1, clip.mirrored ? clip.w : 0, 0);
  g.drawImage(clip.image, (i % clip.cols) * clip.w, Math.floor(i / clip.cols) * clip.h, clip.w, clip.h, 0, 0, clip.w, clip.h);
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
  const { times } = clip, span = times.at(-1) - times[0];
  slider.max = times.length - 1;
  let from = performance.now(), held = matchMedia('(prefers-reduced-motion: reduce)').matches;
  slider.oninput = () => { held = true; frame(canvas, clip, Number(slider.value)); };
  if (held) { slider.value = Math.floor(times.length / 2); slider.oninput(); }
  const tick = (now) => {
    if (!canvas.isConnected || held) return;
    const at = times[0] + (((now - from) / 3000) % (span + 0.25));
    let i = times.findIndex((t) => t > at);
    i = i < 0 ? times.length - 1 : Math.max(0, i - 1);
    if (Number(slider.value) !== i || !tick.drawn) { slider.value = i; frame(canvas, clip, i); tick.drawn = true; }
    requestAnimationFrame(tick);
  };
  from = performance.now();
  requestAnimationFrame(tick);
  return true;
}
