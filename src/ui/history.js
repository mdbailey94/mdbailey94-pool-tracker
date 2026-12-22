// History: everyone who has been named, and every session.

import { $, ICONS, esc, show } from './dom.js';
import { go } from './route.js';
import { SERIES, sparkline, trendChart } from './chart.js';
import { day, height, jumps, time } from '../format.js';
import { shownHeight, summary } from '../session.js';
import { settings } from '../state.js';
import { athleteHistory, loadSessions, shareFile, toCSV } from '../store.js';

const top = (title, back, small = '') => `<header class="top"><a class="icon-btn" href="${back}" aria-label="Back">${ICONS.back}</a><h1>${esc(title)}${small ? `<small>${esc(small)}</small>` : ''}</h1></header>`;
const figure = (value, label) => `<div class="figure"><b>${value}</b><span>${label}</span></div>`;

export function historyPage() {
  const sessions = loadSessions(), people = athleteHistory(sessions), u = settings.unit;
  const page = show(`<div class="page">${top('History', '#/')}
    ${sessions.length ? `
    <section class="section"><h2>Athletes</h2>
      ${people.length ? `<ul class="list people">${people.map((p) => `<li><a href="#/athlete/${encodeURIComponent(p.key)}">
        <div><b>${esc(p.name)}</b><span class="quiet small">${jumps(p.n)}</span></div>
        ${sparkline(p.sessions.slice(-12).map((s) => s.best))}
        <div class="row">${figure(height(p.best, u), `Best, ${u}`)}${figure(height(p.average, u), 'Average')}</div></a></li>`).join('')}</ul>`
    : '<p class="empty">Name the athletes in a session and their best, average and trend appear here.</p>'}</section>
    <section class="section"><h2>Sessions</h2><ul class="list">${sessions.map((s) => {
    const { best } = summary(s.jumps), names = s.names.filter(Boolean).join(', ') || (s.athletes > 1 ? `${s.athletes} athletes` : '1 athlete');
    return `<li><a href="#/review/${encodeURIComponent(s.id)}"><div><b>${esc(day(s.startedAt))}</b><span class="quiet small">${esc(time(s.startedAt))}, ${esc(names)}, ${jumps(s.jumps.length)}</span></div><span></span>${figure(height(shownHeight(best), u), `Best, ${u}`)}</a></li>`;
  }).join('')}</ul></section>
    <div class="row"><button class="btn plain" id="csv" type="button">Export everything as CSV</button></div>`
    : '<p class="empty">No sessions yet. Finish one and it is saved here.</p>'}</div>`);
  const csv = $('#csv', page);
  if (csv) csv.onclick = () => shareFile('jumps-all.csv', toCSV(sessions));
}

export function athletePage(key) {
  const sessions = loadSessions(), p = athleteHistory(sessions).find((q) => q.key === key), u = settings.unit;
  if (!p) { go('#/history', { replace: true }); return; }
  const page = show(`<div class="page">${top(p.name, '#/history')}
    <div class="lane-sum">${figure(height(p.best, u), `Best, ${u}`)}${figure(height(p.average, u), 'Average')}${figure(p.n, 'Jumps')}</div>
    <section class="section"><div class="chart-key small"><span style="--c:${SERIES.best}">Best</span><span style="--c:${SERIES.average}">Average</span></div><div class="chart" id="chart"></div></section>
    <table><thead><tr><th scope="col">Session</th><th scope="col">Jumps</th><th scope="col">Best</th><th scope="col">Average</th></tr></thead><tbody>
      ${[...p.sessions].reverse().map((s) => `<tr><td><a href="#/review/${encodeURIComponent(s.id)}">${esc(day(s.at))}</a></td><td>${s.n}</td><td>${height(s.best, u)}</td><td>${height(s.average, u)}</td></tr>`).join('')}</tbody></table>
    <div class="row"><button class="btn plain" id="csv" type="button">Export CSV</button></div></div>`);
  trendChart($('#chart', page), p.sessions, u);
  $('#csv', page).onclick = () => {
    const mine = sessions.map((s) => ({ ...s, jumps: s.jumps.filter((j) => (s.names[j.athlete] || '').trim().toLocaleLowerCase() === key) })).filter((s) => s.jumps.length);
    shareFile(`jumps-${key.replace(/[^\p{L}\p{N}]+/gu, '-')}.csv`, toCSV(mine));
  };
}
