import { $, $$, ICONS, esc, show } from './dom.js';
import { carry, play, tick } from './motion.js';
import { cameraSupported } from '../capture.js';
import { warmModel } from '../model.js';
import { set, settings } from '../state.js';
import { loadSessions } from '../store.js';
import { openSettings } from './settings.js';

// Each chosen athlete's number makes a small jump.
const HOP = [
  { transform: 'none', easing: 'cubic-bezier(.33,.67,.67,1)' },
  { transform: 'translateY(-9%)', offset: 0.5, easing: 'cubic-bezier(.33,0,.67,.33)' },
  { transform: 'none' },
];

export function homePage({ message = '', onCamera, onFile }) {
  const any = loadSessions().length > 0, camera = cameraSupported();
  const page = show(`<div class="page home">
    <header class="top"><h1>Jump Height</h1>
      ${any ? '<a class="btn plain" href="#/history">History</a>' : ''}
      <button class="icon-btn" id="settings" type="button" aria-label="Settings">${ICONS.settings}</button></header>
    <p class="pick-label" id="pick-label">How many athletes?</p>
    <div class="pick" role="group" aria-labelledby="pick-label">${[1, 2, 3].map((n) => `<button type="button" class="a${n - 1}" data-n="${n}"><b>${n}</b></button>`).join('')}</div>
    <div class="go">
      ${message ? `<p class="error" role="alert">${esc(message)}</p>` : ''}
      ${camera ? '' : '<p class="error">The camera needs a secure (https) address. You can still measure a video.</p>'}
      <button class="btn start" id="start" type="button" ${camera ? '' : 'disabled'}>Start camera</button>
      <label class="btn plain file-btn">Measure a video<input type="file" id="file" accept="video/*"></label>
    </div></div>`);
  const mark = () => $$('[data-n]', page).forEach((b) => {
    const n = Number(b.dataset.n);
    b.classList.toggle('on', n <= settings.athletes);
    b.setAttribute('aria-pressed', String(n === settings.athletes));
  });
  mark();
  $$('[data-n]', page).forEach((b) => { b.onclick = () => {
    set('athletes', Number(b.dataset.n));
    mark();
    tick();
    $$('.pick .on b', page).forEach((num, i) => play(num, HOP, { duration: 420, delay: i * 45, easing: 'linear' }));
    warmModel(settings.athletes);
  }; });
  $('#start', page).onclick = () => { carry($$('.pick .on', page)); onCamera(); };
  $('#settings', page).onclick = () => openSettings();
  $('#file', page).onchange = (ev) => { const [f] = ev.target.files; ev.target.value = ''; if (f) onFile(f); };
  warmModel(settings.athletes);
}
