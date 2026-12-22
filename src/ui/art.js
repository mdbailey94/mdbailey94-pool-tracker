// The drawings: an athlete, and where the phone goes. One figure is used throughout, on the
// home screen, in Setup and wherever there is nothing to show yet.

const HEAD = [60, 28, 17], TRUNK = 'M45 64h30l-5 46H50z';
// Lines and their widths: arms, then legs.
const POSES = {
  stand: [['M39 64L29 92l-1 30', 11], ['M81 64l10 28 1 30', 11], ['M52 122l-3 44v48', 15], ['M68 122l3 44v48', 15]],
  leap: [['M39 64L20 88l-12 26', 11], ['M80 62l11-28 3-30', 11], ['M52 122l-4 42-3 46', 15], ['M68 122l12 34-16 30', 15]],
};
const drawing = (pose) => `<circle cx="${HEAD[0]}" cy="${HEAD[1]}" r="${HEAD[2]}" stroke="none" fill="currentColor"/><path d="${TRUNK}" fill="currentColor" stroke-width="14"/>${POSES[pose].map(([d, w]) => `<path d="${d}" stroke-width="${w}"/>`).join('')}`;
const STAND = drawing('stand'), LEAP = drawing('leap');
const strokes = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';

// 120 by 222: feet at the bottom edge.
export const athlete = (pose = 'stand') => `<svg class="athlete" viewBox="0 0 120 222" aria-hidden="true"><g ${strokes}>${pose === 'leap' ? LEAP : STAND}</g></svg>`;
export const standOrLeap = `<svg class="athlete" viewBox="0 0 120 222" aria-hidden="true"><g class="figure-in" ${strokes}><g class="stand">${STAND}</g><g class="leap">${LEAP}</g></g></svg>`;

const LANES = ['var(--a1)', 'var(--a2)', 'var(--a3)'];
const small = (x, floor, h, i) => {
  const k = h / 222;
  return `<ellipse cx="${x}" cy="${floor}" rx="${h * 0.23}" ry="${h * 0.055}" fill="${LANES[i]}"/><g transform="translate(${x - 60 * k} ${floor - h}) scale(${k})" ${strokes}>${STAND}</g>`;
};

// From the side: the phone low on the floor, the athletes in a line in front of it. The phone
// leans as the real one does (--lean, degrees).
const side = (n, target) => `<svg viewBox="0 0 320 150">
  <path d="M66 96L316 10v118H66z" fill="var(--wash)"/>
  <path d="M8 128h308" stroke="var(--ink)" stroke-width="2" stroke-linecap="round"/>
  ${Array.from({ length: n }, (_, i) => small(n === 1 ? 256 : n === 2 ? 222 + 60 * i : 206 + 44 * i, 126, 104, i)).join('')}
  ${target ? '<g transform="translate(64 126) rotate(-14)"><rect x="-6" y="-58" width="11" height="58" rx="4" fill="none" stroke="var(--ink)" stroke-width="2" stroke-dasharray="4 4"/></g>' : ''}
  <g class="lean"><rect x="58" y="68" width="11" height="58" rx="4" fill="${target ? 'var(--stop)' : 'var(--ink)'}"/></g>
  <path d="M64 142h${n === 1 ? 180 : n === 2 ? 146 : 130}M64 137v10M${n === 1 ? 244 : n === 2 ? 210 : 194} 137v10" stroke="var(--ink)" stroke-width="2" fill="none" stroke-linecap="round"/>
  <text x="${n === 1 ? 152 : n === 2 ? 138 : 128}" y="118" text-anchor="middle">3 to 4 m</text></svg>`;

const phone = (x, y, w, h, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" ${more}/>`;
const turn = (n) => `<svg viewBox="0 0 320 150">
  ${phone(38, 26, 56, 104, 'fill="none" stroke="var(--ink)" stroke-width="3" stroke-dasharray="6 6"')}
  <path d="M112 78h32M132 64l14 14-14 14" stroke="var(--ink)" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  ${phone(166, 38, 144, 82, 'fill="var(--ink)"')}${phone(172, 44, 132, 70, 'fill="var(--ground)"')}
  ${Array.from({ length: n }, (_, i) => small(172 + (132 * (i + 0.5)) / n, 107, 52, i)).join('')}</svg>`;

// From the front: the phone as it hangs now (--roll, degrees) against level.
const level = `<svg viewBox="0 0 320 150">
  ${phone(80, 36, 160, 82, 'fill="none" stroke="var(--ink)" stroke-width="2" stroke-dasharray="6 6"')}
  <g class="roll">${phone(80, 36, 160, 82, 'fill="var(--stop)" fill-opacity=".16" stroke="var(--stop)" stroke-width="5"')}</g>
  <path d="M20 77h36M264 77h36" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/></svg>`;

const light = `<svg viewBox="0 0 320 150"><g stroke="var(--ink)" stroke-width="6" stroke-linecap="round" fill="none">
  <circle cx="160" cy="76" r="24" fill="var(--ink)"/><path d="M160 18v16M160 118v16M102 76h16M202 76h16M119 35l11 11M190 106l11 11M201 35l-11 11M130 106l-11 11"/></g></svg>`;

const film = `<svg viewBox="0 0 320 150"><g stroke="var(--ink)" stroke-width="6" stroke-linejoin="round" fill="none"><rect x="92" y="38" width="94" height="76" rx="12"/><path d="M186 68l42-22v60l-42-22z"/></g><circle cx="139" cy="76" r="13" fill="var(--stop)"/></svg>`;

// kind: 'place' (nothing wrong, nobody in view), 'turn', or what is wrong: see phoneIssues.
export function guideArt(kind, n) {
  return { place: side(n), turn: turn(n), lean: side(n, true), roll: level, light, fps: film }[kind] || '';
}

// The same figure on a canvas, standing at x with the feet on the floor, h tall.
let paths;
export function paintAthlete(g, x, floor, h) {
  paths ??= [[new Path2D(TRUNK), 14], ...POSES.stand.map(([d, w]) => [new Path2D(d), w])];
  const k = h / 222;
  g.save();
  g.translate(x - 60 * k, floor - h);
  g.scale(k, k);
  g.beginPath();
  g.arc(...HEAD, 0, 7);
  g.fill();
  g.fill(paths[0][0]);
  paths.forEach(([p, w]) => { g.lineWidth = w; g.stroke(p); });
  g.restore();
}
