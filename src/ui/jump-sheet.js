// One jump: its replay, how sure the height is, and putting it right. Jumps marked Check can
// be gone through one after the other on the same sheet.

import { $, $$, ICONS, esc, sheet, toast } from './dom.js';
import { play, tick } from './motion.js';
import { player } from './replay-view.js';
import { height } from '../format.js';
import { FLAGS } from '../jump.js';
import { IDENTITY_FLAG } from '../engine.js';
import { needsCheck, shownHeight } from '../session.js';
import { settings } from '../state.js';

const reason = (code) => (code === 'identity' ? IDENTITY_FLAG.text : FLAGS[code]);

function facts(session, j) {
  const u = settings.unit, adj = Number.isFinite(j.offsetM) ? j.offsetM : 0;
  const range = Number.isFinite(j.lowM) && Number.isFinite(j.highM) ? `Likely ${height(j.lowM + adj, u)} to ${height(j.highM + adj, u)}` : '';
  const sure = j.checked ? 'Checked by you' : `${j.confidence.charAt(0).toUpperCase()}${j.confidence.slice(1)} confidence`;
  return [sure, range, adj ? `${height(Math.abs(adj), u)} ${u} ${adj > 0 ? 'added' : 'taken off'} to match a reach test` : ''].filter(Boolean);
}

function body(session, j, { title, of = '', more = '' }) {
  const i = j.athlete, doubt = needsCheck(j), who = (j.flags || []).includes('identity');
  const reasons = (j.flags || []).map(reason).filter(Boolean);
  const rest = Array.from({ length: session.athletes }, (_, n) => n).filter((n) => n !== i);
  return `<div class="sheet-head"><h2${of ? ' class="many"' : ''}><span class="badge a${i}">${i + 1}</span><b>${title}${of ? `<small>${of}</small>` : ''}</b></h2>${more}
      <button class="icon-btn" type="button" data-close aria-label="Close">${ICONS.close}</button></div>
    <div class="replay" hidden><canvas></canvas><input type="range" min="0" value="0" aria-label="Move through the replay"></div>
    <div class="facts"><p class="big">${height(shownHeight(j), settings.unit)}<small>${settings.unit}</small></p>
      ${facts(session, j).map((f) => `<p>${esc(f)}</p>`).join('')}</div>
    ${reasons.length ? `<ul class="reasons">${reasons.map((r) => `<li>${esc(r)}.</li>`).join('')}</ul>` : ''}
    <div class="acts">${doubt ? `<button class="btn" type="button" data-keep>${ICONS.tick}<span>${who ? `Yes, ${esc(session.name(i))}` : 'It is correct'}</span></button>` : ''}
      ${rest.map((n) => `<button type="button" class="move a${n}" data-move="${n}"><small>${doubt && who ? 'No, it was' : 'Move to'}</small><span>${esc(session.name(n))}</span></button>`).join('')}
      <button class="btn stop" type="button" data-remove aria-label="Delete jump">${ICONS.bin}<span>Delete</span></button></div>`;
}

const fill = (d, html) => { $('.jump', d).innerHTML = html; };
function showReplay(d, j) {
  const view = $('.replay', d), box = $('.jump', d);
  player($('canvas', view), $('input', view), j.id).then((ok) => { if (!view.isConnected) return; view.hidden = !ok; box.classList.toggle('with-replay', ok); });
}
// what each button does, as a label for the message: see Session
function onActs(d, session, j, then) {
  $$('[data-move]', d).forEach((b) => { b.onclick = () => then(session.move(j.id, Number(b.dataset.move))); });
  const keep = $('[data-keep]', d);
  if (keep) keep.onclick = () => then(session.keep(j.id));
  $('[data-remove]', d).onclick = () => then(session.remove(j.id));
}

// act(label): saves the change, draws it and says so.
export function openJump(session, j, { act }) {
  const d = sheet('<div class="sheet jump with-replay"></div>');
  fill(d, body(session, j, { title: `${esc(session.name(j.athlete))}, jump ${session.of(j.athlete).indexOf(j) + 1}` }));
  onActs(d, session, j, (label) => { d.close(); act(label); });
  showReplay(d, j);
}

// Every jump marked Check, in the order they were made. change(label): saves and draws
// without a message; undo(): takes back the last change; finish(label): all done.
export function openChecks(session, { change, undo, finish }) {
  const ids = session.jumps.filter(needsCheck).map((j) => j.id), d = sheet('<div class="sheet jump with-replay"></div>');
  let k = 0;
  const done = []; // the places changes were made at, to go back to

  function draw(way = 0) {
    const j = session.find(ids[k]);
    fill(d, body(session, j, {
      title: esc(session.name(j.athlete)),
      of: `Jump ${session.of(j.athlete).indexOf(j) + 1}, check ${k + 1} of ${ids.length}`,
      more: `<button class="icon-btn" type="button" data-undo aria-label="Undo"${done.length ? '' : ' hidden'}>${ICONS.undo}</button>${ids.length > 1 && k < ids.length - 1 ? `<button class="icon-btn" type="button" data-skip aria-label="Next one">${ICONS.next}</button>` : ''}`,
    }));
    if (way) $$('.replay, .facts, .reasons', d).forEach((el) => play(el, [{ transform: `translateX(${way * 60}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380 }));
    onActs(d, session, j, (label) => { done.push(k); change(label); tick(); next(label); });
    const skip = $('[data-skip]', d);
    if (skip) skip.onclick = () => next();
    $('[data-undo]', d).onclick = () => { undo(); k = done.pop(); draw(-1); };
    showReplay(d, j);
    $('.sheet', d).parentElement.scrollTop = 0;
  }
  function next(label) {
    const on = ids.findIndex((id, i) => i > k && session.find(id));
    if (on > 0) { k = on; draw(1); return; }
    d.close();
    if (label) finish(label);
  }
  draw();
}
