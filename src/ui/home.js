import { $, $$, ICONS, notice, show } from './dom.js';
import { standOrLeap } from './art.js';
import { carry, play, tick } from './motion.js';
import { cameraSupported } from '../capture.js';
import { warmModel } from '../model.js';
import { set, settings } from '../state.js';
import { loadSessions } from '../store.js';
import { openSettings } from './settings.js';

// message: { title, text, steps }: why the last start came to nothing.
export function homePage({ message = null, onCamera, onFile }) {
  const any = loadSessions().length > 0, camera = cameraSupported();
  const steps = message?.steps ? `<ol>${message.steps.map((s) => `<li>${s}</li>`).join('')}</ol>` : '';
  const page = show(`<div class="page home">
    <header class="top"><h1>Jump Height</h1>
      <button class="icon-btn" id="settings" type="button" aria-label="Settings">${ICONS.settings}</button></header>
    ${message ? notice(message.title, message.text, { more: steps, error: true }) : ''}
    ${camera ? '' : notice('The camera needs a secure address', 'Open this page with https. You can still measure a video.', { error: true })}
    <h2 id="pick-label">How many athletes?</h2>
    <div class="pick" role="group" aria-labelledby="pick-label">${[1, 2, 3].map((n) => `<button type="button" class="a${n - 1}" data-n="${n}"><b>${n}</b><span class="spot"></span>${standOrLeap}</button>`).join('')}</div>
    <div class="go">
      <button class="btn start" id="start" type="button" ${camera ? '' : 'disabled'}>Start camera</button>
      <div class="row"><label class="btn plain file-btn">Measure a video<input type="file" id="file" accept="video/*"></label>
        ${any ? '<a class="btn plain" href="#/history">History</a>' : ''}</div>
    </div></div>`);
  const mark = () => $$('[data-n]', page).forEach((b) => {
    const n = Number(b.dataset.n);
    b.classList.toggle('on', n <= settings.athletes);
    b.setAttribute('aria-pressed', String(n === settings.athletes));
  });
  mark();
  $$('[data-n]', page).forEach((b) => { b.onclick = () => {
    const before = settings.athletes;
    set('athletes', Number(b.dataset.n));
    mark();
    tick();
    // Those already in the air dip and go up again, so that every tap is answered.
    $$('.pick .on', page).slice(0, before).forEach((lane, i) => play($('.figure-in', lane), { transform: ['none', 'translateY(9%)', 'none'] }, { duration: 420, delay: i * 45 }));
    warmModel(settings.athletes);
  }; });
  $('#start', page).onclick = () => { carry($$('.pick .on', page)); onCamera(); };
  $('#settings', page).onclick = () => openSettings();
  $('#file', page).onchange = (ev) => { const [f] = ev.target.files; ev.target.value = ''; if (f) onFile(f); };
  warmModel(settings.athletes);
}
