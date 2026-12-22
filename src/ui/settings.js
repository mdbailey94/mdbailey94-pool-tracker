import { $, $$, ICONS, sheet, toast } from './dom.js';
import { play, tick } from './motion.js';
import { signed } from '../format.js';
import { set, settings } from '../state.js';
import { deleteAllClips } from '../clips.js';
import { forgetClips } from './replay-view.js';

const choice = (key, options) => `<div class="seg" role="group" style="--n:${options.length};--i:${options.findIndex(([v]) => v === settings[key])}"><i></i>${options.map(([v, text]) => `<button type="button" data-set="${key}" data-value="${v}">${text}</button>`).join('')}</div>`;

// onCamera: the camera or lens changed. onChange: something on the page behind needs redrawing.
export function openSettings({ hasWide = false, onCamera, onChange } = {}) {
  const d = sheet(`<div class="sheet">
    <div class="sheet-head"><h2>Settings</h2><button class="icon-btn" type="button" data-close aria-label="Close">${ICONS.close}</button></div>
    <div class="setting"><p>Camera</p>${choice('facing', [['user', 'Front'], ['environment', 'Back']])}
      ${hasWide ? choice('wide', [[true, 'Wide lens'], [false, 'Standard lens']]) : ''}
      <p class="quiet small">With the front camera the screen faces the athletes, so they see their numbers.</p></div>
    <div class="setting"><p>Units</p>${choice('unit', [['cm', 'Centimetres'], ['in', 'Inches']])}</div>
    <div class="setting"><p>Match a Vertec or wall test</p>
      <div class="stepper"><button class="icon-btn" type="button" data-step="-1" aria-label="Less">−</button><b></b><button class="icon-btn" type="button" data-step="1" aria-label="More">+</button></div>
      <p class="quiet small">Reach tests also count rising onto the toes, so they read higher. Set the usual difference here and it is added to every new jump.</p></div>
    <div class="setting"><p>Replays</p>${choice('replays', [[true, 'Keep on this phone'], [false, 'Off']])}
      <p class="quiet small">Pictures stay on this phone and are kept for the last 10 sessions. <button class="link" type="button" data-wipe>Delete all replays</button></p></div></div>`, { onClose: () => onChange?.() });

  // Shows the settings as they are now.
  const refresh = () => {
    $$('.seg', d).forEach((seg) => $$('button', seg).forEach((b, i) => {
      const on = String(settings[b.dataset.set]) === b.dataset.value;
      b.setAttribute('aria-pressed', String(on));
      if (on) seg.style.setProperty('--i', i);
    }));
    $('.stepper b', d).textContent = signed(settings.offset, settings.unit);
  };
  $$('[data-set]', d).forEach((b) => {
    b.onclick = () => {
      const key = b.dataset.set, value = b.dataset.value === 'true' ? true : b.dataset.value === 'false' ? false : b.dataset.value;
      if (settings[key] === value) return;
      set(key, value);
      refresh();
      tick();
      if (key === 'facing' || key === 'wide') onCamera?.();
    };
  });
  $$('[data-step]', d).forEach((b) => {
    b.onclick = () => {
      const way = Number(b.dataset.step), step = settings.unit === 'in' ? 0.25 / 39.3701 : 0.005;
      const next = (Math.round(settings.offset / step) + way) * step, was = settings.offset;
      set('offset', Math.max(-0.3, Math.min(0.3, Math.abs(next) < 1e-9 ? 0 : next)));
      refresh();
      if (settings.offset === was) return;
      play($('.stepper b', d), [{ transform: `translateY(${way * 40}%)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 260 });
      tick();
    };
  });
  const wipe = $('[data-wipe]', d), wipeText = wipe.textContent;
  wipe.onclick = async () => {
    if (!wipe.dataset.sure) { wipe.dataset.sure = '1'; wipe.textContent = 'Tap again to delete all replays'; return; }
    await deleteAllClips();
    forgetClips();
    toast('Replays deleted');
    delete wipe.dataset.sure;
    wipe.textContent = wipeText;
  };
  refresh();
}
