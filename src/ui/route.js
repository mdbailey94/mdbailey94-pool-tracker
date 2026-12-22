// Which screen is showing. It is kept in the browser's history, so the back gesture works,
// but not in the address: some iPhones ask for the camera again whenever that changes.
//
// Screens: '#/' home, '#/camera', '#/review/<session>', '#/history', '#/athlete/<key>'.

let render = () => {};

export const here = () => history.state?.at || location.hash || '#/';

// replace: the screen being left should not be gone back to.
export function go(at, { replace = false } = {}) {
  if (at !== here()) history[replace ? 'replaceState' : 'pushState']({ at }, '');
  render();
}

// Moves the history on without drawing anything.
export const mark = (at) => history.pushState({ at }, '');

export function onRoute(fn) {
  render = fn;
  window.addEventListener('popstate', () => render());
  window.addEventListener('hashchange', () => render()); // an address typed by hand
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest('a[href^="#/"]');
    if (!a || ev.metaKey || ev.ctrlKey) return;
    ev.preventDefault();
    go(a.getAttribute('href'));
  });
}
