// Small helpers shared by the screens.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
export const ICONS = {
  back: icon('<path d="M15 5l-7 7 7 7"/>'),
  close: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
  edit: icon('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>'),
  settings: icon('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>'),
  undo: icon('<path d="M9 7L4 12l5 5"/><path d="M4 12h10a5 5 0 010 10h-2" transform="translate(0 -2)"/>'),
};

const page = $('#page');
// Draws a page. Its scroll position starts at the top unless the page is only redrawn.
export function show(html, { keepScroll = false } = {}) {
  page.innerHTML = html;
  if (!keepScroll) window.scrollTo(0, 0);
  return page;
}

// A panel over the page. Closes with its button, a tap outside or when the screen changes.
export function sheet(html, { onClose } = {}) {
  const d = document.createElement('dialog');
  d.innerHTML = html;
  document.body.append(d);
  d.addEventListener('click', (ev) => { if (ev.target === d || ev.target.closest('[data-close]')) d.close(); });
  d.addEventListener('close', () => {
    const t = $('#toast');
    if (d.contains(t)) document.body.append(t); // a message still showing outlives the sheet
    d.remove();
    onClose?.();
  });
  d.showModal();
  return d;
}

let toastTimer;
export function toast(text, { action, onAction, ms = 6000 } = {}) {
  const el = $('#toast');
  clearTimeout(toastTimer);
  // A modal sheet covers the page, so the message goes inside it.
  ($$('dialog[open]').at(-1) || document.body).append(el);
  el.className = `toast${action ? '' : ' plain'}`;
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  el.hidden = false;
  const hide = () => { el.hidden = true; document.body.append(el); };
  if (action) $('button', el).onclick = () => { hide(); onAction(); };
  toastTimer = setTimeout(hide, ms);
}
export const hideToast = () => { const el = $('#toast'); el.hidden = true; document.body.append(el); };
