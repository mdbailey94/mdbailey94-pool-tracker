// Which screen is showing. It is kept in the browser's history, so the back gesture works,
// but not in the address: some iPhones ask for the camera again whenever that changes.
//
// Screens: '#/' home, '#/camera', '#/review/<session>', '#/history', '#/athlete/<key>'.

import { setDirection, skipMotion } from './motion.js';

let render = () => {}, showing = null;
const DEPTH = { '': 0, history: 1, athlete: 2, review: 3, camera: 4 };
const depth = (at) => DEPTH[at.split('/')[1]] ?? 0;
const scrolled = new Map(); // where each screen was left

export const here = () => history.state?.at || location.hash || '#/';

// replace: the screen being left should not be gone back to.
export function go(at, { replace = false } = {}) {
  if (at !== here()) history[replace ? 'replaceState' : 'pushState']({ at }, '');
  turn();
}

// swiped: the phone has already shown the page moving, so it is not moved again.
function turn({ swiped = false } = {}) {
  const at = here(), way = showing === null || swiped ? 0 : Math.sign(depth(at) - depth(showing));
  if (showing !== null) scrolled.set(showing, window.scrollY);
  const back = showing !== null && depth(at) < depth(showing);
  showing = at;
  if (swiped) skipMotion(render); else { setDirection(way); render(); setDirection(0); }
  if (back && here() === at) window.scrollTo(0, scrolled.get(at) || 0);
}

// Moves the history on without drawing anything.
export const mark = (at) => history.pushState({ at }, '');

export function onRoute(fn) {
  render = fn;
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', (ev) => turn({ swiped: ev.hasUAVisualTransition !== false }));
  window.addEventListener('hashchange', () => { if (here() !== showing) turn(); }); // an address typed by hand
  turn();
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest('a[href^="#/"]');
    if (!a || ev.metaKey || ev.ctrlKey) return;
    ev.preventDefault();
    go(a.getAttribute('href'));
  });
}
