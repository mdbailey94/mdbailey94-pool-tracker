// Review: the session as one sheet of numbers, to read out, write down or put right.

import { $, $$, ICONS, esc, notice, show, toast } from './dom.js';
import { arrive, carry, play, POP, rearrange, runTo, tick } from './motion.js';
import { back, go } from './route.js';
import { openChecks, openJump } from './jump-sheet.js';
import { openNames } from './names.js';
import { forgetClips, still } from './replay-view.js';
import { day, height, jumps as jumpsText, time } from '../format.js';
import { needsCheck, shownHeight, summary } from '../session.js';
import { dropSession, openSession, persist, settings } from '../state.js';
import { loadSessions, shareFile, toCSV } from '../store.js';

export function reviewPage(id, { onMore }) {
  const session = openSession(id), unit = settings.unit;
  if (!session) { go('#/', { replace: true }); return null; }
  let pictures = false, full = !loadSessions().some((s) => s.id === id);

  const save = () => { full = !persist(session); return !full; };
  // After any change: it shows, and can be taken back.
  const say = (label) => toast(label, { action: 'Undo', onAction: undo });
  const change = (label) => { if (!label) return false; save(); redrawn(); return true; };
  const act = (label) => { if (change(label)) { tick(); say(label); } };
  function takeBack() {
    const label = session.undo();
    if (label) { save(); redrawn(); }
    return label;
  }
  const undo = () => {
    const label = takeBack();
    // The message lies over the button it came from, so it carries on in its place.
    if (label) toast(`Undone: ${label.charAt(0).toLowerCase()}${label.slice(1)}`, session.past.length ? { action: 'Undo', onAction: undo } : { ms: 2500 });
  };

  // Draws the page again and shows what changed: jumps move to their new place, numbers run.
  function redrawn() {
    const root = $('#page'), figures = () => $$('.lane .figure b', root), was = figures().map((b) => b.textContent);
    const held = document.activeElement?.closest?.('#page [data-jump], #page [id]'), undone = $('#undo', root)?.hidden === false;
    rearrange(root, '.tile', (b) => b.dataset.jump, () => draw(true));
    const now = figures();
    if (now.length === was.length) now.forEach((b, i) => runTo(b, was[i]));
    const button = $('#undo', root);
    if (!undone && !button.hidden) play(button, { transform: ['scale(.4)', 'none'] }, { duration: 480, easing: POP });
    if (held) (held.dataset.jump ? $$('[data-jump]', root).find((b) => b.dataset.jump === held.dataset.jump) : document.getElementById(held.id))?.focus({ preventScroll: true });
  }

  const tile = (j, i, best) => `<li><button class="tile${j === best ? ' best' : ''}${needsCheck(j) ? ' doubt' : ''}" type="button" data-jump="${esc(j.id)}"
      aria-label="Jump ${i + 1}, ${height(shownHeight(j), unit)} ${unit}${j === best ? ', best' : ''}${needsCheck(j) ? ', needs checking' : ''}">
      <span class="tile-num">${height(shownHeight(j), unit)}</span>${needsCheck(j) ? `<span class="mark">${ICONS.ask}</span>` : ''}<canvas aria-hidden="true"></canvas></button></li>`;

  const lane = (i) => {
    const mine = session.of(i), { best, average } = summary(mine), top = best ? height(shownHeight(best), unit) : '–';
    return `<section class="lane a${i}" aria-label="${esc(session.name(i))}">
      <button class="lane-head" type="button" data-lane="${i}" aria-label="${esc(session.name(i))}, best ${top} ${unit}. ${session.names[i] ? 'Change name' : 'Add name'}">
        <span class="lane-name">${session.names[i] ? `<span>${esc(session.names[i])}</span>` : `${ICONS.edit}<span>Add name</span>`}</span>
        <span class="figure"><b>${top}</b><span>Best, ${unit}</span></span></button>
      <p class="lane-sum"><span class="figure"><b>${height(average, unit)}</b><span>Average</span></span></p>
      <ol class="tiles">${mine.map((j, k) => tile(j, k, best)).join('')}</ol></section>`;
  };

  function draw(keepScroll = false) {
    const checks = session.jumps.filter(needsCheck).length;
    const page = show(`<div class="page review${pictures ? '' : ' no-picture'}">
      <header class="top"><a class="icon-btn" href="#/" data-back aria-label="Back">${ICONS.back}</a>
        <h1>${esc(day(session.startedAt))}<small>${esc(time(session.startedAt))}, ${jumpsText(session.jumps.length)}</small></h1>
        <button class="icon-btn" id="undo" type="button" aria-label="Undo" ${session.past.length ? '' : 'hidden'}>${ICONS.undo}</button></header>
      ${checks ? `<button class="btn check" id="check" type="button"><span class="mark">${ICONS.ask}</span>Check ${jumpsText(checks)}</button>` : ''}
      ${full && session.jumps.length ? notice('This session is not saved', 'The phone has no room left. Export it before you leave this page.', { error: true, more: '<button class="btn plain" id="again" type="button">Try saving again</button>' }) : ''}
      <div class="lanes" style="--n:${session.athletes}" data-n="${session.athletes}">${Array.from({ length: session.athletes }, (_, i) => lane(i)).join('')}</div>
      <div class="row"><button class="btn more" id="more" type="button">Add more jumps</button>
        <button class="btn plain" id="csv" type="button">Export CSV</button>
        <button class="btn stop" id="delete" type="button">Delete session</button></div></div>`, { keepScroll });
    $('#undo', page).onclick = undo;
    $$('[data-lane]', page).forEach((b) => { b.onclick = () => names(Number(b.dataset.lane)); });
    $$('[data-jump]', page).forEach((b) => { b.onclick = () => { const j = session.find(b.dataset.jump); if (j) openJump(session, j, { act }); }; });
    if (checks) $('#check', page).onclick = () => openChecks(session, { change, undo: takeBack, finish: say });
    const again = $('#again', page);
    if (again) again.onclick = () => { if (save()) { redrawn(); toast('Saved', { ms: 2500 }); } else toast('Still no room', { ms: 2500 }); };
    loadPictures(page);
    $('#more', page).onclick = () => { carry($$('.lane-head', page)); onMore(session); };
    $('#csv', page).onclick = () => shareFile(`jumps-${session.startedAt.slice(0, 10)}.csv`, toCSV([session.toRecord()]));
    const del = $('#delete', page);
    del.onclick = () => {
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'Tap again to delete'; setTimeout(() => { if (del.isConnected) { delete del.dataset.sure; del.textContent = 'Delete session'; } }, 4000); return; }
      dropSession(session.id);
      forgetClips();
      back('#/');
    };
  }

  // Each name is saved as it is given; the page follows once the sheet is gone.
  function names(first) {
    let last = null;
    openNames(session, first, {
      rename: (i, name) => { const label = session.rename(i, name); if (label) { last = label; save(); } },
      onClose: () => { if (last) { redrawn(); say(last); } },
    });
  }

  function loadPictures(page) {
    $$('[data-jump]:not(.pictured)', page).forEach((b) => still($('canvas', b), b.dataset.jump).then((ok) => {
      if (!ok) return;
      b.classList.add('pictured');
      pictures = true;
      $('.page', page)?.classList.remove('no-picture');
    }));
  }

  draw();
  // Straight from the camera, the athletes' panels fold up into these headings.
  if (arrive($$('.lane-head', $('#page')))) $$('.lane-sum, .tiles, .page > .row', $('#page')).forEach((el) => play(el, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 160, fill: 'backwards' }));
  return () => loadPictures($('#page')); // for replays that were still being saved
}
