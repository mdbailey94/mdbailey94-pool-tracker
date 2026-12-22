// History: everyone who has been named, and every session.

import { $, $$, ICONS, esc, show } from './dom.js';
import { athlete } from './art.js';
import { go } from './route.js';
import { sessionBars, sparkline, trendChart } from './chart.js';
import { tick } from './motion.js';
import { day, height, jumps, month, time } from '../format.js';
import { shownHeight, summary } from '../session.js';
import { settings } from '../state.js';
import { athleteHistory, loadSessions, shareFile, toCSV } from '../store.js';
import { trend } from '../trend.js';

const MANY = 12; // rows before there is something to search

const top = (title, above, small = '') => `<header class="top"><a class="icon-btn" href="${above}" data-back aria-label="Back">${ICONS.back}</a><h1>${esc(title)}${small ? `<small>${esc(small)}</small>` : ''}</h1></header>`;
const figure = (value, label) => `<span class="figure"><b>${value}</b><span>${label}</span></span>`;

let showing = 'people'; // the list that was last looked at, and what was looked for
let looking = '';

const personRow = (p, u) => `<li data-find="${esc(p.name)}"><a href="#/athlete/${encodeURIComponent(p.key)}">
  <span class="who"><b>${esc(p.name)}</b><span>${p.sessions.length === 1 ? '1 session' : `${p.sessions.length} sessions`}</span></span>
  ${sparkline(p.sessions.slice(-12).map((s) => s.average))}${figure(height(p.best, u), `Best, ${u}`)}</a></li>`;

function sessionRow(s, u) {
  const names = s.names.slice(0, s.athletes).filter(Boolean).join(', '), date = day(s.startedAt);
  const bests = Array.from({ length: s.athletes }, (_, i) => {
    const { best } = summary(s.jumps.filter((j) => j.athlete === i)), who = s.names[i] || `Athlete ${i + 1}`;
    return `<span class="chip a${i}"><span class="for-readers">${esc(who)}, best </span>${best ? height(shownHeight(best), u) : '–'}</span>`;
  }).join('');
  return `<li data-find="${esc(`${names} ${date} ${month(s.startedAt)}`)}"><a href="#/review/${encodeURIComponent(s.id)}">
    <span class="who"><b>${esc(date)}</b><span>${names ? esc(names) : `${esc(time(s.startedAt))}, ${jumps(s.jumps.length)}`}</span></span><span class="bests">${bests}</span></a></li>`;
}

function byMonth(sessions, u) {
  const months = new Map();
  for (const s of sessions) { const m = month(s.startedAt); months.set(m, [...(months.get(m) || []), s]); }
  return [...months].map(([m, list]) => `<section class="month"><h3>${esc(m)}</h3><ul class="list">${list.map((s) => sessionRow(s, u)).join('')}</ul></section>`).join('');
}

export function historyPage() {
  const sessions = loadSessions(), people = athleteHistory(sessions), u = settings.unit;
  if (!sessions.length) {
    show(`<div class="page">${top('History', '#/')}<div class="empty">${athlete('leap')}<h2>No sessions yet</h2><p>Finish one and it is saved here.</p><a class="btn" href="#/" data-back>Start a session</a></div></div>`);
    return;
  }
  const many = people.length > MANY || sessions.length > MANY;
  const page = show(`<div class="page history" data-show="${showing}">${top('History', '#/')}
    <div class="find">
      <div class="seg" role="group" aria-label="Show" style="--n:2"><i></i><button type="button" data-list="people">Athletes</button><button type="button" data-list="sessions">Sessions</button></div>
      ${many ? `<label class="search">${ICONS.search}<input type="search" placeholder="Name or date" value="${esc(looking)}" aria-label="Find a name or a date" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"></label>` : ''}</div>
    <div class="both"><section class="people" aria-label="Athletes"><h2>Athletes</h2>
      ${people.length ? `<ul class="list">${people.map((p) => personRow(p, u)).join('')}</ul>` : `<div class="empty">${athlete()}<p>Name the athletes in a session, and how each of them is doing appears here.</p></div>`}</section>
    <section class="sessions" aria-label="Sessions"><h2>Sessions</h2>${byMonth(sessions, u)}</section></div>
    <p class="nothing" role="status" hidden></p>
    <div class="row"><button class="btn plain" id="csv" type="button">Export everything as CSV</button></div></div>`);

  const turnTo = (list) => {
    showing = list;
    $('.history', page).dataset.show = list;
    $('.seg', page).style.setProperty('--i', list === 'people' ? 0 : 1);
    $$('[data-list]', page).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.list === list)));
  };
  $$('[data-list]', page).forEach((b) => { b.onclick = () => { turnTo(b.dataset.list); find(); tick(); }; });
  function find() {
    // What was typed as it stands, or failing that each word of it somewhere.
    const words = looking.toLocaleLowerCase().split(/[\s,]+/).filter(Boolean), rows = $$('[data-find]', page).map((li) => [li, ` ${li.dataset.find.toLocaleLowerCase().replace(/[\s,]+/g, ' ')}`]);
    const whole = ` ${words.join(' ')}`, asIs = rows.some(([, text]) => text.includes(whole));
    rows.forEach(([li, text]) => { li.hidden = asIs ? !text.includes(whole) : !words.every((w) => text.includes(` ${w}`)); });
    $$('.month', page).forEach((m) => { m.hidden = !$('li:not([hidden])', m); });
    const none = !$$('[data-find]:not([hidden])', page).some((li) => li.offsetParent);
    $('.nothing', page).hidden = !words.length || !none;
    $('.nothing', page).textContent = words.length && none ? `Nothing found for “${looking.trim()}”` : '';
  }
  const input = $('.search input', page);
  if (input) input.oninput = () => { looking = input.value; find(); }; else looking = '';
  turnTo(people.length ? showing : 'sessions');
  find();
  $('#csv', page).onclick = () => shareFile('jumps-all.csv', toCSV(sessions));
}

// The answer to "is this athlete getting better?", in words and with an arrow.
function verdict(p, u) {
  const t = trend(p.sessions);
  if (!t) return '';
  const icon = ['down', 'level', 'up'][t.way + 1];
  const say = ({ way, change }) => (way ? `${way > 0 ? 'Up' : 'Down'} ${height(Math.abs(change), u)} ${u}` : 'Steady');
  const against = t.over === 1 ? 'Average of the last session, against the one before' : `Average of the last ${t.over} sessions, against the ${t.over} before`;
  return `<div class="verdict">${ICONS[icon]}<p><b>${say(t)}</b><span>${against}</span></p></div>
    ${t.since ? `<p class="since">Since ${esc(day(p.sessions[0].at))}: <b>${say(t.since)}</b></p>` : ''}`;
}

export function athletePage(key) {
  const sessions = loadSessions(), p = athleteHistory(sessions).find((q) => q.key === key), u = settings.unit;
  if (!p) { go('#/history', { replace: true }); return; }
  const record = p.sessions.find((s) => s.best === p.best), only = p.sessions.length === 1;
  const page = show(`<div class="page person">${top(p.name, '#/history')}
    <div class="answer">${verdict(p, u)}
      <div class="figures">${figure(height(p.best, u), `Best, ${u}`)}${figure(height(p.average, u), 'Average')}${figure(p.n, p.n === 1 ? 'Jump' : 'Jumps')}</div></div>
    <div class="chart" id="chart"></div>
    <section class="sessions"><h2>${only ? 'Session' : 'Sessions'}</h2><ul class="list">
      ${[...p.sessions].reverse().map((s) => `<li><a href="#/review/${encodeURIComponent(s.id)}"><span class="who"><b>${esc(day(s.at))}</b><span>${jumps(s.n)}${s === record && !only ? ', best so far' : ''}</span></span>${figure(height(s.average, u), 'Average')}${figure(height(s.best, u), 'Best')}</a></li>`).join('')}</ul></section>
    <div class="row"><button class="btn plain" id="csv" type="button">Export CSV</button></div></div>`);
  const theirs = (s) => s.jumps.filter((j) => (s.names[j.athlete] || '').trim().toLocaleLowerCase() === key);
  if (only) sessionBars($('#chart', page), theirs(sessions.find((s) => s.id === p.sessions[0].id)).map(shownHeight), u);
  else trendChart($('#chart', page), p.sessions, u);
  $('#csv', page).onclick = () => {
    const mine = sessions.map((s) => ({ ...s, jumps: theirs(s) })).filter((s) => s.jumps.length);
    shareFile(`jumps-${key.replace(/[^\p{L}\p{N}]+/gu, '-')}.csv`, toCSV(mine));
  };
}
