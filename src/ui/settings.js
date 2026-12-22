import { $, $$, ICONS, sheet, toast } from './dom.js';
import { signed } from '../format.js';
import { set, settings } from '../state.js';
import { deleteAllClips } from '../clips.js';
import { forgetClips } from './replay-view.js';

const choice = (key, options, current) => `<div class="seg" role="group">${options.map(([v, text]) => `<button type="button" data-set="${key}" data-value="${v}" aria-pressed="${String(current) === String(v)}">${text}</button>`).join('')}</div>`;

// onCamera: the camera or lens changed. onChange: something on the page behind needs redrawing.
export function openSettings({ hasWide = false, onCamera, onChange } = {}) {
  const body = () => `
    <div class="sheet-head"><h2>Settings</h2><button class="icon-btn" type="button" data-close aria-label="Close">${ICONS.close}</button></div>
    <div class="setting"><p>Camera</p>${choice('facing', [['user', 'Front'], ['environment', 'Back']], settings.facing)}
      ${hasWide ? choice('wide', [[true, 'Wide lens'], [false, 'Standard lens']], settings.wide) : ''}
      <p class="quiet small">With the front camera the screen faces the athletes, so they see their numbers.</p></div>
    <div class="setting"><p>Units</p>${choice('unit', [['cm', 'Centimetres'], ['in', 'Inches']], settings.unit)}</div>
    <div class="setting"><p>Match a Vertec or wall test</p>
      <div class="stepper"><button class="icon-btn" type="button" data-step="-1" aria-label="Less">−</button><b>${signed(settings.offset, settings.unit)}</b><button class="icon-btn" type="button" data-step="1" aria-label="More">+</button></div>
      <p class="quiet small">Reach tests also count rising onto the toes, so they read higher. Set the usual difference here and it is added to every new jump.</p></div>
    <div class="setting"><p>Replays</p>${choice('replays', [[true, 'Keep on this phone'], [false, 'Off']], settings.replays)}
      <p class="quiet small">Pictures stay on this phone and are kept for the last 10 sessions. <button class="link" type="button" data-wipe>Delete all replays</button></p></div>`;
  const d = sheet('<div class="sheet"></div>', { onClose: () => onChange?.() });
  const render = () => {
    $('.sheet', d).innerHTML = body();
    $$('[data-set]', d).forEach((b) => {
      b.onclick = () => {
        const key = b.dataset.set, value = b.dataset.value === 'true' ? true : b.dataset.value === 'false' ? false : b.dataset.value;
        if (settings[key] === value) return;
        set(key, value);
        render();
        if (key === 'facing' || key === 'wide') onCamera?.();
      };
    });
    $$('[data-step]', d).forEach((b) => {
      b.onclick = () => {
        const step = settings.unit === 'in' ? 0.25 / 39.3701 : 0.005;
        const next = (Math.round(settings.offset / step) + Number(b.dataset.step)) * step;
        set('offset', Math.max(-0.3, Math.min(0.3, Math.abs(next) < 1e-9 ? 0 : next)));
        render();
        $(`[data-step="${b.dataset.step}"]`, d).focus();
      };
    });
    const wipe = $('[data-wipe]', d);
    wipe.onclick = async () => {
      if (wipe.dataset.sure) { await deleteAllClips(); forgetClips(); toast('Replays deleted'); render(); } else { wipe.dataset.sure = '1'; wipe.textContent = 'Tap again to delete all replays'; }
    };
  };
  render();
}
