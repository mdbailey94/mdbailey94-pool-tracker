// Best and average per session over time, as inline SVG.

import { esc } from './dom.js';
import { POP, play, tick } from './motion.js';
import { day, height, inUnit } from '../format.js';

export const SERIES = { best: '#08182f', average: '#2f7fd6' };

const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

export function sparkline(values) {
  if (values.length < 2) return '<span class="sparkline"></span>';
  const lo = Math.min(...values), hi = Math.max(...values), span = Math.max(hi - lo, 0.03);
  const pts = values.map((v, i) => [5 + (78 * i) / (values.length - 1), 30 - (24 * (v - lo)) / span]);
  const [x, y] = pts.at(-1);
  return `<svg class="sparkline" viewBox="0 0 88 36" aria-hidden="true"><path d="${path(pts)}" fill="none" stroke="#7d8aa0" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="4" fill="${SERIES.best}"/></svg>`;
}

// Round steps that give three to five lines.
function ticks(lo, hi) {
  const raw = (hi - lo) / 3, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= raw);
  const out = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(v);
  return out;
}

// sessions: [{ at, best, average }], oldest first. Sessions are spaced evenly.
export function trendChart(el, sessions, unit) {
  const W = Math.max(300, Math.min(900, el.clientWidth || 340)), H = Math.round(Math.max(170, Math.min(300, W * 0.62, window.innerHeight * 0.55)));
  const L = 34, R = 50, T = 14, B = 28;
  const all = sessions.flatMap((s) => [inUnit(s.best, unit), inUnit(s.average, unit)]);
  const pad = unit === 'in' ? 1 : 2, marks = ticks(Math.max(0, Math.min(...all) - pad), Math.max(...all) + pad);
  const lo = marks[0], hi = marks.at(-1);
  const x = (i) => (sessions.length < 2 ? (L + W - R) / 2 : L + 8 + ((W - L - R - 8) * i) / (sessions.length - 1));
  const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const line = (k) => sessions.map((s, i) => [x(i), y(inUnit(s[k], unit))]);
  const last = sessions.length - 1, ends = ['best', 'average'].map((k) => line(k)[last][1]);
  // The two end labels keep a line's height between them.
  if (ends[1] - ends[0] < 17) { const mid = (ends[0] + ends[1]) / 2; ends[0] = mid - 8.5; ends[1] = mid + 8.5; }
  const short = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Best and average height per session. The table below has every value.">
    ${marks.map((v) => `<line class="grid" x1="${L}" x2="${W - R + 8}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    <line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="#46546a" stroke-width="1" visibility="hidden"/>
    ${['average', 'best'].map((k) => `<path class="line" pathLength="1" d="${path(line(k))}" fill="none" stroke="${SERIES[k]}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${line(k).map(([a, b], i) => `<circle data-i="${i}" cx="${a}" cy="${b}" r="${sessions.length > 30 ? 2.5 : 4.5}" fill="${SERIES[k]}" stroke="#fff" stroke-width="2"/>`).join('')}`).join('')}
    ${['best', 'average'].map((k, n) => `<text class="value" x="${x(last) + 10}" y="${ends[n] + 5}">${height(sessions[last][k], unit)}</text>`).join('')}
    <text x="${L}" y="${H - 6}">${esc(short(sessions[0].at))}</text>${last ? `<text x="${x(last)}" y="${H - 6}" text-anchor="middle">${esc(short(sessions[last].at))}</text>` : ''}</svg>
    <p class="chart-read small quiet">${last ? 'Touch the chart to read a session' : 'One session so far. The trend starts with the next one.'}</p>`;
  const svg = el.querySelector('svg'), cross = svg.querySelector('.cross'), out = el.querySelector('.chart-read');
  // The lines draw themselves from the first session to the last, the points as they pass.
  svg.querySelectorAll('.line').forEach((l) => play(l, [{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }], { duration: 700, delay: 140, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'backwards' }));
  svg.querySelectorAll('circle').forEach((c) => play(c, { transform: ['scale(0)', 'none'] }, { duration: 380, delay: 140 + (600 * c.dataset.i) / Math.max(1, last), easing: POP, fill: 'backwards' }));
  let shown = -1;
  const read = (ev) => {
    const box = svg.getBoundingClientRect(), px = ((ev.clientX - box.left) / box.width) * W;
    const i = sessions.reduce((b, _, k) => (Math.abs(x(k) - px) < Math.abs(x(b) - px) ? k : b), 0), s = sessions[i];
    if (i === shown) return;
    cross.classList.toggle('on', shown >= 0); // glides from the second one on
    shown = i;
    cross.style.transform = `translateX(${x(i)}px)`;
    cross.setAttribute('visibility', 'visible');
    svg.querySelectorAll('circle').forEach((c) => c.classList.toggle('on', Number(c.dataset.i) === i));
    tick();
    out.textContent = `${day(s.at)}: best ${height(s.best, unit)}, average ${height(s.average, unit)} ${unit}`;
  };
  svg.onpointerdown = read;
  svg.onpointermove = read;
}
