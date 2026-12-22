// How an athlete is doing over time, as inline SVG.

import { esc } from './dom.js';
import { POP, play, tick } from './motion.js';
import { day, height, inUnit } from '../format.js';
import { evened } from '../trend.js';

const MANY = 14; // sessions beyond which the line is evened out, or it would only zigzag

const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

export function sparkline(values) {
  if (values.length < 2) return '<span class="sparkline"></span>';
  const lo = Math.min(...values), hi = Math.max(...values), span = Math.max(hi - lo, 0.04), mid = (hi + lo) / 2;
  const pts = values.map((v, i) => [5 + (62 * i) / (values.length - 1), 18 - (24 * (v - mid)) / span]);
  const [x, y] = pts.at(-1);
  return `<svg class="sparkline" viewBox="0 0 72 36" aria-hidden="true"><path d="${path(pts)}"/><circle cx="${x}" cy="${y}" r="4.5"/></svg>`;
}

// Round steps that give three to five lines.
function ticks(lo, hi) {
  const raw = (hi - lo) / 3, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= raw);
  const out = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(v);
  return out;
}

const size = (el) => {
  const W = Math.max(280, Math.min(900, el.clientWidth || 340));
  return [W, Math.round(Math.max(170, Math.min(300, W * 0.6, window.innerHeight * 0.55)))];
};
const gridLines = (marks, y, x0, x1) => marks.map((v) => `<line class="grid" x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}"/><text x="${x0 - 8}" y="${y(v) + 5}" text-anchor="end">${v}</text>`).join('');

// sessions: [{ at, best, average }], oldest first and two at least. Sessions are spaced evenly.
// record: the one with the athlete's best, which a doubtful jump elsewhere may exceed.
export function trendChart(el, sessions, unit, record) {
  const [W, H] = size(el), many = sessions.length > MANY, L = 34, R = 18, T = 26, B = 28;
  const best = sessions.map((s) => inUnit(s.best, unit)), raw = sessions.map((s) => inUnit(s.average, unit));
  const line = many ? evened(sessions).map((m) => inUnit(m, unit)) : raw;
  const pad = unit === 'in' ? 0.5 : 1, marks = ticks(Math.max(0, Math.min(...raw, ...best) - pad), Math.max(...best) + pad);
  const lo = marks[0], hi = marks.at(-1), last = sessions.length - 1, top = sessions.indexOf(record);
  const x = (i) => L + 10 + ((W - L - R - 10) * i) / last, y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const short = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const labelAt = Math.max(L + 40, Math.min(W - 44, x(top)));
  el.innerHTML = `<p class="chart-key"><span class="line">${many ? 'Average, evened out' : 'Average'}</span><span class="dot">Best</span></p>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Average and best height per session. The list below has every value.">
    ${gridLines(marks, y, L, W - 4)}
    <line class="cross" x1="0" x2="0" y1="${T - 6}" y2="${H - B}" visibility="hidden"/>
    ${best.map((v, i) => `<circle class="best" data-i="${i}" cx="${x(i)}" cy="${y(v)}" r="${many ? 3 : 5}"/>`).join('')}
    <path class="average" pathLength="1" d="${path(line.map((v, i) => [x(i), y(v)]))}"/>
    ${many ? '' : raw.map((v, i) => `<circle class="average" data-i="${i}" cx="${x(i)}" cy="${y(v)}" r="5.5"/>`).join('')}
    <circle class="record" cx="${x(top)}" cy="${y(best[top])}" r="${many ? 7 : 9}"/><text class="value" x="${labelAt}" y="${y(best[top]) - 14}" text-anchor="middle">Best ${height(sessions[top].best, unit)}</text>
    <text x="${L}" y="${H - 6}">${esc(short(sessions[0].at))}</text><text x="${W - 4}" y="${H - 6}" text-anchor="end">${esc(short(sessions[last].at))}</text></svg>
    <p class="chart-read">Touch the chart to read a session</p>`;
  const svg = el.querySelector('svg'), cross = svg.querySelector('.cross'), out = el.querySelector('.chart-read');
  // The line draws itself from the first session to the last, the points as it passes.
  play(svg.querySelector('path.average'), [{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }], { duration: 700, delay: 140, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'backwards' });
  svg.querySelectorAll('[data-i]').forEach((c) => play(c, { transform: ['scale(0)', 'none'] }, { duration: 380, delay: 140 + (600 * c.dataset.i) / last, easing: POP, fill: 'backwards' }));
  let shown = -1;
  const read = (ev) => {
    const box = svg.getBoundingClientRect(), px = ((ev.clientX - box.left) / box.width) * W;
    const i = sessions.reduce((b, _, k) => (Math.abs(x(k) - px) < Math.abs(x(b) - px) ? k : b), 0), s = sessions[i];
    if (i === shown) return;
    cross.classList.toggle('on', shown >= 0); // glides from the second one on
    shown = i;
    cross.style.transform = `translateX(${x(i)}px)`;
    cross.setAttribute('visibility', 'visible');
    svg.querySelectorAll('[data-i]').forEach((c) => c.classList.toggle('on', Number(c.dataset.i) === i));
    tick();
    out.innerHTML = `<b>${esc(day(s.at))}</b> average ${height(s.average, unit)}, best ${height(s.best, unit)} ${unit}`;
  };
  svg.onpointerdown = read;
  svg.onpointermove = read;
}

// Only one session: its jumps, one after the other.
export function sessionBars(el, heights, unit) {
  const [W, H] = size(el), n = heights.length, B = 26, T = 28, values = heights.map((h) => inUnit(h, unit)), top = Math.max(...values, 1);
  const step = W / Math.max(4, n), wide = Math.min(64, step * 0.85), x = (i) => (W - step * n) / 2 + step * (i + 0.5), y = (v) => T + (H - T - B) * (1 - Math.max(0, v) / top);
  const first = values.indexOf(Math.max(...values));
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Every jump of the session: ${heights.map((h) => height(h, unit)).join(', ')} ${unit}">
    ${values.map((v, i) => `<rect class="${i === first ? 'on' : ''}" x="${x(i) - wide / 2}" y="${y(v)}" width="${wide}" height="${H - B - y(v)}" rx="6"/>${n <= 10 || i === first ? `<text class="value" x="${x(i)}" y="${y(v) - 8}" text-anchor="middle">${height(heights[i], unit)}</text>` : ''}${n <= 20 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${i + 1}</text>` : ''}`).join('')}</svg>
    <p class="chart-read">One session so far, jump by jump. The trend starts with the next one.</p>`;
  el.querySelectorAll('rect').forEach((r, i) => play(r, { transform: ['scaleY(0)', 'none'] }, { duration: 520, delay: 80 + 40 * i, fill: 'backwards' }));
}
