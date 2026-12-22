// How things move. Three rules:
// - What was asked for happens at once; the movement only shows it. Nothing waits for an
//   animation, and anything that moves can be tapped or interrupted.
// - Only transform and opacity change, which the phone's graphics chip does by itself: during
//   a session the rest of the phone is busy measuring.
// - Someone who asked their phone for less motion gets none.

const $$ = (sel, root) => [...root.querySelectorAll(sel)]; // not from dom.js, which uses this file

const less = matchMedia('(prefers-reduced-motion: reduce)');
let skipping = false;
export const calm = () => less.matches || skipping;
// Does something without showing it move.
export function skipMotion(fn) { skipping = true; try { fn(); } finally { skipping = false; } }

// A spring as an easing curve: damping under 1 swings past the end before it settles.
const springs = Boolean(window.CSS?.supports?.('transition-timing-function', 'linear(0, 1)'));
function spring(damping, fallback) {
  if (!springs) return fallback;
  const w = 6.9 / damping, d = w * Math.sqrt(1 - damping ** 2);
  const at = (t) => 1 - Math.exp(-damping * w * t) * (Math.cos(d * t) + ((damping * w) / d) * Math.sin(d * t));
  return `linear(${Array.from({ length: 41 }, (_, i) => (i === 40 ? 1 : Number(at(i / 40).toFixed(4)))).join(', ')})`;
}
export const POP = spring(0.55, 'cubic-bezier(.3, 1.5, .6, 1)'); // small things: buttons, marks
export const SETTLE = spring(0.88, 'cubic-bezier(.22, 1, .36, 1)'); // large things: pages, sheets
document.documentElement.style.setProperty('--pop', POP);
document.documentElement.style.setProperty('--settle', SETTLE);

export function play(el, frames, options = {}) {
  if (!el?.animate || calm()) return null;
  return el.animate(frames, { duration: 380, easing: SETTLE, ...options });
}
const after = (animation, fn) => { if (animation) animation.onfinish = animation.oncancel = fn; else fn(); };

// A light tap in the hand, on phones that can (iPhones cannot from a web page). Never while
// the camera is measuring: it would shake the picture.
export const tick = () => { if (!document.body.classList.contains('on-camera')) try { navigator.vibrate?.(8); } catch { /* optional */ } };

// ---- something on its way out: still seen, no longer there for taps or screen readers

function retire(el) {
  el.inert = true;
  el.setAttribute('aria-hidden', 'true');
  el.removeAttribute('role');
  [el, ...$$('[id]', el)].forEach((e) => e.removeAttribute('id'));
  return el;
}
const box = (el) => el.getBoundingClientRect();
const from = (a, b) => `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`;
const seen = (r) => r.width > 0 && r.height > 0;

// Leaves a copy of an element where it is and plays it out.
export function fadeAway(el, frames, options) {
  if (calm() || !seen(box(el))) return;
  const r = box(el), copy = retire(el.cloneNode(true)), pictures = $$('canvas', el);
  $$('canvas', copy).forEach((c, i) => { if (pictures[i].width) c.getContext('2d').drawImage(pictures[i], 0, 0); });
  Object.assign(copy.style, { position: 'fixed', margin: 0, left: `${r.left}px`, top: `${r.top}px`, right: 'auto', bottom: 'auto', width: `${r.width}px`, height: `${r.height}px`, transform: 'none', zIndex: 21, pointerEvents: 'none' });
  document.body.append(copy);
  after(play(copy, frames, { duration: 200, easing: 'ease-out', fill: 'forwards', ...options }), () => copy.remove());
}

// ---- from page to page: deeper comes in from the right, back goes out to the right

const page = document.querySelector('#page');
const clips = Boolean(window.CSS?.supports?.('overflow-x', 'clip')); // older phones fade instead
let direction = 0, leaving = null;
export const setDirection = (d) => { direction = d; };

export function leavePage() {
  leaving?.remove();
  leaving = null;
  page.getAnimations?.().forEach((a) => a.cancel());
  const old = page.firstElementChild;
  if (!old || calm()) { page.replaceChildren(); return; }
  const holder = document.createElement('div');
  holder.className = 'page-leaving';
  old.style.marginTop = `${-window.scrollY}px`;
  holder.append(old); // the page itself, not a copy: its pictures come along
  page.replaceChildren();
  document.body.append(retire(holder));
  leaving = holder;
  const d = clips ? direction : 0, gone = () => { holder.remove(); if (leaving === holder) leaving = null; };
  direction = 0;
  holder.style.zIndex = d > 0 ? -1 : 5;
  if (!d) after(play(holder, { opacity: [1, 0] }, { duration: 200, easing: 'ease-out', fill: 'forwards' }), gone);
  else {
    after(play(holder, { transform: ['none', `translateX(${d > 0 ? -25 : 100}%)`] }, { duration: 460, fill: 'forwards' }), gone);
    play(page, { transform: [`translateX(${d > 0 ? 100 : -25}%)`, 'none'] }, { duration: 460 });
  }
}

// ---- the athletes' colours: blocks on one screen become the blocks of the next

let carried = null;
export function carry(els) {
  carried = { at: performance.now(), blocks: els.map((el) => ({ r: box(el), green: el.classList.contains('ok') })) };
}
// Whether anything was carried here.
export function arrive(els) {
  const c = carried;
  carried = null;
  if (!c || calm() || performance.now() - c.at > 600) return false;
  els.forEach((el, i) => {
    const b = c.blocks[i], r = box(el);
    if (!b || !seen(r) || !seen(b.r)) return;
    const block = document.createElement('div');
    block.className = 'carried';
    block.style.setProperty('--lane', getComputedStyle(el).getPropertyValue('--lane'));
    Object.assign(block.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    document.body.append(block);
    const timing = { duration: 440, delay: i * 28, fill: 'both' };
    play(block, { transform: [from(b.r, r), 'none'] }, timing);
    if (b.green) { // the green of a label that said Ready gives way to the athlete's own colour
      const green = block.appendChild(document.createElement('i'));
      play(green, { opacity: [1, 0] }, { duration: 110, delay: timing.delay, easing: 'ease-out', fill: 'both' });
    }
    after(play(block, [{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], { ...timing, easing: 'linear' }), () => block.remove());
    play(el, [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1, offset: 0.56 }, { opacity: 1 }], { ...timing, easing: 'linear', fill: 'backwards' });
  });
  return true;
}

// One element that changes place and size, such as the camera picture. change: does it.
export function reshape(el, change) {
  const a = box(el);
  change();
  const b = box(el);
  if (seen(a) && seen(b)) play(el, { transformOrigin: ['0 0', '0 0'], transform: [from(a, b), 'none'] }, { duration: 460 });
}

// ---- a page redrawn after a change: what stayed glides to its new place, what is new pops
// in, what is gone shrinks away. key: tells which is which.

export function rearrange(root, selector, key, redraw) {
  if (calm()) { redraw(); return; }
  const before = new Map($$(selector, root).map((el) => [key(el), { el, r: box(el) }]));
  redraw();
  const kept = new Set();
  $$(selector, root).forEach((el) => {
    const was = before.get(key(el)), r = box(el);
    kept.add(key(el));
    if (!was) play(el, [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 480, easing: POP });
    else if (Math.abs(was.r.left - r.left) > 1 || Math.abs(was.r.top - r.top) > 1) {
      el.style.zIndex = 2;
      after(play(el, { transform: [`translate(${was.r.left - r.left}px, ${was.r.top - r.top}px)`, 'none'] }, { duration: 520 }), () => { el.style.zIndex = ''; });
    }
  });
  before.forEach(({ el, r }, k) => {
    if (kept.has(k)) return;
    Object.assign(retire(el).style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, zIndex: 3, pointerEvents: 'none' });
    document.body.append(el);
    after(play(el, { transform: ['none', 'scale(.4)'], opacity: [1, 0] }, { duration: 220, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' }), () => el.remove());
  });
}

// A number that changes runs to its new value.
export function runTo(el, was) {
  const text = el.textContent, a = parseFloat(was), b = parseFloat(text), digits = (text.split('.')[1] || '').length;
  if (calm() || was === text || !Number.isFinite(a) || !Number.isFinite(b)) return;
  const began = performance.now();
  const step = (t) => {
    const p = Math.min(1, Math.max(0, (t - began) / 420));
    if (!el.isConnected) return;
    el.textContent = p < 1 ? (b + (a - b) * (1 - p) ** 3).toFixed(digits) : text;
    if (p < 1) requestAnimationFrame(step);
  };
  el.textContent = a.toFixed(digits);
  requestAnimationFrame(step);
}

// ---- sheets: rise, follow the finger, and leave the way they are thrown

// top: it comes down from the top edge, and is not pulled.
export function moveSheet(d, { close, top = false }) {
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  document.body.append(scrim);
  play(scrim, { opacity: [0, 1] }, { duration: 260, easing: 'ease-out' });
  const low = () => box(d).bottom >= window.innerHeight - 1; // rests on the bottom edge
  play(d, top ? { transform: ['translateY(-100%)', 'none'] } : low() ? { transform: ['translateY(100%)', 'none'] } : { transform: ['translateY(36px) scale(.94)', 'none'] }, { duration: low() ? 480 : 420 });
  if (!low() && !top) play(d, { opacity: [0, 1] }, { duration: 110, easing: 'ease-out' });

  let start = null, y = 0, speed = 0, last = 0;
  const place = (v) => { y = v; d.style.transform = v ? `translateY(${v}px)` : ''; scrim.style.opacity = v ? Math.max(0, 1 - v / d.offsetHeight) : ''; };
  d.addEventListener('touchstart', (ev) => {
    if (top || start?.on) return; // another finger: the first still has the sheet
    start = ev.touches.length === 1 && !ev.target.closest('input') && d.scrollTop <= 0 ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null;
    speed = 0;
  }, { passive: true });
  d.addEventListener('touchmove', (ev) => {
    if (!start) return;
    const p = ev.touches[0], dy = p.clientY - start.y;
    if (!start.on) {
      if (dy <= 0 || Math.abs(p.clientX - start.x) > dy) { if (Math.abs(dy) + Math.abs(p.clientX - start.x) > 8) start = null; return; }
      start.on = true;
      d.getAnimations?.().forEach((a) => a.cancel());
      last = ev.timeStamp;
    }
    ev.preventDefault();
    const next = Math.max(0, dy), dt = Math.max(1, ev.timeStamp - last);
    speed = 0.6 * speed + 0.4 * ((next - y) / dt);
    last = ev.timeStamp;
    place(next);
  }, { passive: false });
  const end = (ev) => {
    if (!start?.on) { start = null; return; }
    if (ev.type === 'touchend' && ev.touches.length) return;
    start = null;
    if (ev.timeStamp - last > 80) speed = 0; // held still before letting go
    if (ev.type === 'touchend' && (speed > 0.45 || y > d.offsetHeight * 0.4)) { close(); return; }
    const was = y;
    place(0);
    play(d, { transform: [`translateY(${was}px)`, 'none'] }, { duration: 420 });
  };
  d.addEventListener('touchend', end);
  d.addEventListener('touchcancel', end);

  // The sheet has been closed already; this is only what is seen of it leaving.
  return () => {
    const r = y, fade = scrim.style.opacity || 1;
    d.classList.add('leaving');
    retire(d);
    const down = low() || r, options = { duration: Math.max(140, 260 - 120 * Math.max(0, speed)), easing: r ? 'ease-out' : 'cubic-bezier(.4, 0, .9, .6)', fill: 'forwards' };
    after(play(scrim, { opacity: [fade, 0] }, { ...options, easing: 'ease-out' }), () => scrim.remove());
    after(play(d, top ? { transform: ['none', 'translateY(-100%)'] } : down ? { transform: [`translateY(${r}px)`, `translateY(${d.offsetHeight + 20}px)`] } : { transform: ['none', 'translateY(14px) scale(.96)'], opacity: [1, 0] }, down || top ? options : { duration: 130, easing: 'ease-out', fill: 'forwards' }), () => d.remove());
  };
}

// iPhones only show a button as pressed when the page listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true });
