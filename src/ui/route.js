// Which screen is showing. It is kept in the browser's history, so the back gesture works,
// but not in the address: some iPhones ask for the camera again whenever that changes.
//
// Screens: '#/' home, '#/camera', '#/review/<session>', '#/history', '#/athlete/<key>'.

import { setDirection, skipMotion } from './motion.js';

let render = () => {}, showing = null, asked = false;
const DEPTH = { '': 0, history: 1, athlete: 2, review: 3, camera: 4 };
const depth = (at) => DEPTH[at.split('/')[1]] ?? 0;
const scrolled = new Map(); // where each screen was left

export const here = () => history.state?.at || location.hash || '#/';
const deep = () => history.state?.deep || 0; // how many of the app's own screens lie behind this one

// replace: the screen being left should not be gone back to.
export function go(at, { replace = false } = {}) {
  if (at !== here()) history[replace ? 'replaceState' : 'pushState']({ at, deep: deep() + (replace ? 0 : 1) }, '');
  turn();
}

// To the screen this one was opened from. above: where to go when there is none, as after
// opening the app here.
export function back(above = '#/') {
  if (!deep()) { go(above, { replace: true }); return; }
  asked = true;
  history.back();
}

// From the camera to what comes after it. Back where it was opened from, that screen is
// returned to instead of being piled on top of itself.
export function leaveCamera(at) {
  if (here() !== '#/camera') go(at); // ended with the back gesture: the camera is already gone
  else if (history.state.from === at) back(at);
  else go(at, { replace: true });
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
export const mark = (at) => history.pushState({ at, deep: deep() + 1, from: here() }, '');

export function onRoute(fn) {
  render = fn;
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', (ev) => {
    const swiped = !asked && ev.hasUAVisualTransition !== false;
    asked = false;
    turn({ swiped });
  });
  window.addEventListener('hashchange', () => { if (here() !== showing) turn(); }); // an address typed by hand
  turn();
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest('a[href^="#/"]');
    if (!a || ev.metaKey || ev.ctrlKey) return;
    ev.preventDefault();
    if (a.hasAttribute('data-back')) back(a.getAttribute('href')); else go(a.getAttribute('href'));
  });
}
