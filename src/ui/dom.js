// Small helpers shared by the screens.

import { POP, fadeAway, leavePage, moveSheet, play } from './motion.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
export const ICONS = {
  back: icon('<path d="M15 5l-7 7 7 7"/>'),
  next: icon('<path d="M9 5l7 7-7 7"/>'),
  close: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
  edit: icon('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>'),
  settings: icon('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>'),
  undo: icon('<path d="M9 7L4 12l5 5"/><path d="M4 12h10a5 5 0 010 10h-2" transform="translate(0 -2)"/>'),
  bin: icon('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  search: icon('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>'),
  tick: icon('<path d="M5 13l5 5L19 7"/>'),
  ask: icon('<path d="M8 8.5a4 4 0 117 2.6c-1.3 1.2-3 1.8-3 3.9M12 19.5v.01"/>'),
  star: icon('<path d="M12 3.5l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.8l6-.8z" fill="currentColor"/>'),
  alert: icon('<path d="M12 4L2.5 20h19zM12 10.5v4M12 17.2v.01"/>'),
  // what an athlete, or the trend, should do or does
  up: icon('<path d="M12 21V4M5 11l7-7 7 7"/>'),
  down: icon('<path d="M12 3v17M5 13l7 7 7-7"/>'),
  left: icon('<path d="M21 12H4M11 5l-7 7 7 7"/>'),
  right: icon('<path d="M3 12h17M13 5l7 7-7 7"/>'),
  apart: icon('<path d="M10 12H2M6 8l-4 4 4 4M14 12h8M18 8l4 4-4 4"/>'),
  level: icon('<path d="M3 12h17"/>'),
  onto: icon('<path d="M12 2.5v12M7 9.5l5 5 5-5"/><path d="M3 18.5c0 4 18 4 18 0"/>'),
  still: icon('<path d="M8 5v14M16 5v14"/>'),
  feet: icon('<path d="M7.5 4c2.2 0 2.8 3 2.5 6l-.5 4h-4L5 10C4.7 7 5.3 4 7.5 4zM16.5 4c2.2 0 2.8 3 2.5 6l-.5 4h-4l-.5-4c-.3-3 .3-6 2.5-6zM5.8 17.5h3.5v1a1.75 1.75 0 01-3.5 0zM14.7 17.5h3.5v1a1.75 1.75 0 01-3.5 0z"/>'),
};

// Says what happened and what to do about it, where it belongs on the page.
// more: HTML that follows, such as steps or a button.
export const notice = (title, text = '', { more = '', error = false } = {}) => `<div class="notice${error ? ' error' : ''}"${error ? ' role="alert"' : ''}>${ICONS.alert}<div><b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ''}${more}</div></div>`;

const page = $('#page');
// Draws a page. Its scroll position starts at the top unless the page is only redrawn.
export function show(html, { keepScroll = false } = {}) {
  if (!keepScroll) leavePage();
  page.innerHTML = html;
  if (!keepScroll) {
    window.scrollTo(0, 0);
    const h1 = $('h1', page); // where a screen reader carries on reading
    if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
  }
  return page;
}

// A panel over the page. Closes with its button, a tap outside, a pull down or when the
// screen changes.
// top: it hangs from the top of the screen, clear of the keyboard.
export function sheet(html, { onClose, top = false } = {}) {
  const d = document.createElement('dialog'), native = d.close.bind(d);
  d.innerHTML = html;
  if (top) d.className = 'from-top';
  document.body.append(d);
  let leave = null;
  const closed = () => {
    if (!leave) return;
    const t = $('#toast'), out = leave;
    leave = null;
    if (d.contains(t)) document.body.append(t); // a message still showing outlives the sheet
    out();
    onClose?.();
  };
  d.close = () => { native(); closed(); };
  d.addEventListener('close', closed); // closed by the browser itself
  d.addEventListener('cancel', (ev) => { ev.preventDefault(); d.close(); });
  d.addEventListener('click', (ev) => { if (ev.target === d || ev.target.closest('[data-close]')) d.close(); });
  d.showModal();
  leave = moveSheet(d, { close: () => d.close(), top });
  return d;
}

// A message comes down over the title at the top of the page, never over the jumps it is
// about. Its Undo sits where the page keeps its own.
let toastTimer;
export function toast(text, { action, onAction, ms = 6000 } = {}) {
  const el = $('#toast');
  clearTimeout(toastTimer);
  // A modal sheet covers the page, so the message goes inside it.
  ($$('dialog[open]').at(-1) || document.body).append(el);
  el.className = `toast${action ? '' : ' plain'}`;
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  el.hidden = false;
  play(el, { transform: ['translateY(-110px)', 'none'] }, { duration: 520, easing: POP });
  if (action) $('button', el).onclick = () => { hideToast(); onAction(); };
  toastTimer = setTimeout(hideToast, ms);
}
export function hideToast() {
  const el = $('#toast');
  clearTimeout(toastTimer);
  if (!el.hidden) fadeAway(el, { opacity: [1, 0], transform: ['none', 'translateY(-24px)'] });
  el.hidden = true;
  document.body.append(el);
}
