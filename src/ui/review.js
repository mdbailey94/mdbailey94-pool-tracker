// Review: every jump by athlete, to read out, write down or put right.

import { $, $$, ICONS, esc, sheet, show, toast } from './dom.js';
import { arrive, carry, play, POP, rearrange, runTo, tick } from './motion.js';
import { go } from './route.js';
import { forgetClips, player, still } from './replay-view.js';
import { day, height, jumps as jumpsText, time } from '../format.js';
import { FLAGS } from '../jump.js';
import { IDENTITY_FLAG } from '../engine.js';
import { needsCheck, shownHeight, summary } from '../session.js';
import { dropSession, openSession, persist, settings } from '../state.js';
import { knownNames, loadSessions, shareFile, toCSV } from '../store.js';

const reason = (code) => (code === 'identity' ? IDENTITY_FLAG.text : FLAGS[code]);

export function reviewPage(id, { onMore }) {
  const session = openSession(id);
  if (!session) { go('#/', { replace: true }); return null; }
  const unit = () => settings.unit;
  let pictures = false;

  const save = () => persist(session) || (toast('The phone is out of storage. This change was not saved.'), false);
  // After any change. redraw: false leaves the page as it is, so that a tap or the keyboard
  // that ended the change still finds its target.
  const act = (label, { redraw = true } = {}) => {
    if (!label || !save()) return;
    if (redraw) redrawn();
    const back = $('#undo');
    if (back?.hidden) { back.hidden = false; play(back, { transform: ['scale(.4)', 'none'] }, { duration: 480, easing: POP }); }
    tick();
    toast(label, { action: 'Undo', onAction: undo });
  };
  const undo = () => {
    const label = session.undo();
    if (label) { redrawn(); if (save()) toast(`Undone: ${label.charAt(0).toLowerCase()}${label.slice(1)}`, { ms: 2500 }); }
  };

  // Draws the page again and shows what changed: jumps move to their new place, numbers run.
  function redrawn() {
    const root = $('#page'), figures = () => $$('.lane .figure b', root), was = figures().map((b) => b.textContent);
    rearrange(root, '.tile', (b) => b.dataset.jump, () => draw(true));
    const now = figures();
    if (now.length === was.length) now.forEach((b, i) => runTo(b, was[i]));
  }

  const tile = (j, i, best) => `<li><button class="tile${j === best ? ' best' : ''}" type="button" data-jump="${esc(j.id)}"
      aria-label="Jump ${i + 1}, ${height(shownHeight(j), unit())} ${unit()}${j === best ? ', best' : ''}${needsCheck(j) ? ', needs checking' : ''}">
      <canvas aria-hidden="true"></canvas>${needsCheck(j) ? '<span class="mark">Check</span>' : ''}
      <span class="tile-num">${height(shownHeight(j), unit())}<small>${j === best ? 'Best' : ''}</small></span></button></li>`;

  const lane = (i) => {
    const mine = session.of(i), { best, average } = summary(mine);
    return `<section class="lane a${i}" aria-label="${esc(session.name(i))}">
      <label class="lane-head"><span class="badge" aria-hidden="true">${i + 1}</span>
        <input type="text" data-name="${i}" value="${esc(session.names[i])}" placeholder="Add name" list="names" maxlength="40" autocapitalize="words" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="Name of athlete ${i + 1}">${ICONS.edit}</label>
      <div class="lane-sum"><div class="figure"><b>${best ? height(shownHeight(best), unit()) : '–'}</b><span>Best, ${unit()}</span></div>
        <div class="figure"><b>${height(average, unit())}</b><span>Average</span></div>
        <div class="figure"><b>${mine.length}</b><span>${mine.length === 1 ? 'Jump' : 'Jumps'}</span></div></div>
      <ol class="tiles">${mine.map((j, k) => tile(j, k, best)).join('')}</ol></section>`;
  };

  function draw(keepScroll = false) {
    const checks = session.jumps.filter(needsCheck).length;
    const page = show(`<div class="page${pictures ? '' : ' no-picture'}">
      <header class="top"><a class="icon-btn" href="#/" aria-label="Home">${ICONS.back}</a>
        <h1>${esc(day(session.startedAt))}<small>${esc(time(session.startedAt))}, ${jumpsText(session.jumps.length)}${checks ? `, ${checks} to check` : ''}</small></h1>
        <button class="icon-btn" id="undo" type="button" aria-label="Undo" ${session.past.length ? '' : 'hidden'}>${ICONS.undo}</button></header>
      <datalist id="names">${knownNames(loadSessions()).map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="lanes" style="--n:${session.athletes}">${Array.from({ length: session.athletes }, (_, i) => lane(i)).join('')}</div>
      <div class="row"><button class="btn" id="more" type="button">Add more jumps</button>
        <button class="btn plain" id="csv" type="button">Export CSV</button>
        <button class="btn stop" id="delete" type="button">Delete session</button></div></div>`, { keepScroll });
    $('#undo', page).onclick = undo;
    $$('[data-name]', page).forEach((el) => {
      el.onkeydown = (ev) => { if (ev.key === 'Enter') el.blur(); };
      el.onchange = () => act(session.rename(Number(el.dataset.name), el.value), { redraw: false });
    });
    $$('[data-jump]', page).forEach((b) => {
      b.onclick = () => openJump(session.find(b.dataset.jump));
    });
    loadPictures(page);
    $('#more', page).onclick = () => { carry($$('.lane-head', page)); onMore(session); };
    $('#csv', page).onclick = () => shareFile(`jumps-${session.startedAt.slice(0, 10)}.csv`, toCSV([session.toRecord()]));
    const del = $('#delete', page);
    del.onclick = () => {
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'Tap again to delete'; setTimeout(() => { if (del.isConnected) { delete del.dataset.sure; del.textContent = 'Delete session'; } }, 4000); return; }
      dropSession(session.id);
      forgetClips();
      go('#/', { replace: true });
    };
  }

  function loadPictures(page) {
    $$('[data-jump]:not(.pictured)', page).forEach((b) => still($('canvas', b), b.dataset.jump).then((ok) => {
      if (!ok) return;
      b.classList.add('pictured');
      pictures = true;
      $('.page', page)?.classList.remove('no-picture');
    }));
  }

  function openJump(j) {
    if (!j) return;
    const i = j.athlete, k = session.of(i).indexOf(j), adj = Number.isFinite(j.offsetM) ? j.offsetM : 0;
    const range = Number.isFinite(j.lowM) && Number.isFinite(j.highM) ? `Likely between ${height(j.lowM + adj, unit())} and ${height(j.highM + adj, unit())} ${unit()}` : '';
    const reasons = (j.flags || []).map(reason).filter(Boolean);
    const d = sheet(`<div class="sheet with-replay">
      <div class="sheet-head"><h2><span class="badge a${i}">${i + 1}</span>${esc(session.name(i))}, jump ${k + 1}</h2>
        <button class="icon-btn" type="button" data-close aria-label="Close">${ICONS.close}</button></div>
      <div class="replay" hidden><canvas></canvas><input type="range" min="0" value="0" aria-label="Move through the replay"></div>
      <div class="big">${height(shownHeight(j), unit())}<small>${unit()}<br>${j.checked ? 'Checked by you' : `${j.confidence.charAt(0).toUpperCase()}${j.confidence.slice(1)} confidence`}</small></div>
      <p class="quiet">${range ? `${range}. ` : ''}${Math.round(j.flightTime * 1000)} ms in the air.${adj ? ` Includes ${height(Math.abs(adj), unit())} ${unit()} ${adj > 0 ? 'added' : 'taken off'} to match a reach test.` : ''}</p>
      ${reasons.length ? `<ul class="reasons">${reasons.map((r) => `<li>${esc(r)}.</li>`).join('')}</ul>` : ''}
      ${session.athletes > 1 ? `<div class="setting"><p>Move to</p><div class="move">${Array.from({ length: session.athletes }, (_, n) => (n === i ? '' : `<button type="button" class="a${n}" data-move="${n}">${esc(session.name(n))}</button>`)).join('')}</div></div>` : ''}
      <div class="row">${needsCheck(j) ? '<button class="btn" type="button" data-keep>It is correct</button>' : ''}<button class="btn stop" type="button" data-remove>Delete jump</button></div></div>`);
    const then = (label) => { d.close(); act(label); };
    $$('[data-move]', d).forEach((b) => { b.onclick = () => then(session.move(j.id, Number(b.dataset.move))); });
    const keep = $('[data-keep]', d);
    if (keep) keep.onclick = () => then(session.keep(j.id));
    $('[data-remove]', d).onclick = () => then(session.remove(j.id));
    const view = $('.replay', d);
    player($('canvas', view), $('input', view), j.id).then((ok) => { view.hidden = !ok; if (!ok) $('.sheet', d).classList.remove('with-replay'); });
  }

  draw();
  // Straight from the camera, the athletes' panels fold up into these headings.
  if (arrive($$('.lane-head', $('#page')))) $$('.lane-sum, .tiles, .page > .row', $('#page')).forEach((el) => play(el, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 160, fill: 'backwards' }));
  return () => loadPictures($('#page')); // for replays that were still being saved
}
