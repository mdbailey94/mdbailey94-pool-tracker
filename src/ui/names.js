// Naming the athletes: all of them on one sheet. Names used before are one tap each, and a
// tap goes on to the next athlete, so a known team is named without the keyboard.

import { $, $$, esc, sheet } from './dom.js';
import { play, POP, tick } from './motion.js';
import { athleteHistory, loadSessions } from '../store.js';

const same = (a, b) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

// rename(i, name): saves it. onClose: the sheet is gone.
export function openNames(session, first, { rename, onClose }) {
  const n = session.athletes, others = loadSessions().filter((s) => s.id !== session.id);
  // Whoever jumped last comes first.
  const known = athleteHistory(others).sort((a, b) => Date.parse(b.sessions.at(-1).at) - Date.parse(a.sessions.at(-1).at)).map((p) => p.name);
  const team = others.find((s) => s.names.some(Boolean))?.names.slice(0, n) || [];
  const again = team.filter(Boolean).length > 1 && !session.names.some(Boolean);
  const d = sheet(`<div class="sheet names">
    <div class="sheet-head"><h2>Who jumped?</h2><button class="btn" type="button" data-close>Done</button></div>
    <div class="fields" style="--n:${n}">${Array.from({ length: n }, (_, i) => `<label class="a${i}"><b aria-hidden="true">${i + 1}</b><input type="text" data-name="${i}" value="${esc(session.names[i])}" placeholder="Name" maxlength="40" autocapitalize="words" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="${i < n - 1 ? 'next' : 'done'}" aria-label="Name of athlete ${i + 1}"></label>`).join('')}</div>
    <div class="chips" role="group" aria-label="Names used before"></div></div>`, { top: true, onClose: () => { fields.forEach((_, i) => save(i)); onClose(); } });
  const fields = $$('[data-name]', d), chips = $('.chips', d);
  let now = first;

  const save = (i) => { rename(i, fields[i].value); fields[i].value = session.names[i]; };
  function turnTo(i) {
    now = i;
    fields.forEach((f, k) => f.parentElement.classList.toggle('now', k === i));
    offer();
  }
  // Names used before that fit what has been typed, without those already given.
  function offer() {
    const typed = same(fields[now].value, session.names[now]) ? '' : fields[now].value.trim().toLocaleLowerCase();
    const free = known.filter((name) => !fields.some((f, k) => (k === now ? f.value === name : same(f.value, name))));
    const fits = free.filter((name) => name.toLocaleLowerCase().split(' ').some((w, k, all) => all.slice(k).join(' ').startsWith(typed))).slice(0, 24);
    const all = again && !fields.some((f) => f.value) ? `<button type="button" class="team" data-team>Same as last time: ${esc(team.filter(Boolean).join(', '))}</button>` : '';
    chips.innerHTML = all + fits.map((name) => `<button type="button" data-pick="${esc(name)}">${esc(name)}</button>`).join('');
    chips.hidden = !chips.innerHTML;
  }
  const bounce = (f) => play(f.parentElement, { transform: ['scale(.95)', 'none'] }, { duration: 420, easing: POP });

  chips.addEventListener('pointerdown', (ev) => ev.preventDefault()); // the keyboard stays as it is
  chips.addEventListener('mousedown', (ev) => ev.preventDefault());
  chips.onclick = (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    tick();
    if ('team' in b.dataset) { fields.forEach((f, i) => { if (team[i]) { f.value = team[i]; save(i); bounce(f); } }); offer(); return; }
    const typing = document.activeElement === fields[now];
    fields[now].value = b.dataset.pick;
    save(now);
    bounce(fields[now]);
    const next = [...fields.keys()].map((k) => (now + 1 + k) % n).find((k) => !fields[k].value);
    if (next === undefined) { fields[now].blur(); offer(); return; }
    if (typing) fields[next].focus(); else turnTo(next);
  };
  fields.forEach((f, i) => {
    f.onfocus = () => { turnTo(i); f.select(); };
    f.oninput = offer;
    f.onchange = () => { save(i); offer(); };
    f.onkeydown = (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      if (i < n - 1) fields[i + 1].focus(); else { f.blur(); d.close(); }
    };
  });
  turnTo(first);
  // With names to choose from there may be nothing to type.
  if (!known.length || session.names[first]) fields[first].focus();
}
