// Jump Height: which screen is showing, and how one leads to the next.

import { $$, hideToast, toast } from './ui/dom.js';
import { go, here, mark, onRoute } from './ui/route.js';
import { homePage } from './ui/home.js';
import { cameraRunning, finish, startCamera } from './ui/camera.js';
import { cancelReading, readVideo, reading } from './ui/reader.js';
import { reviewPage } from './ui/review.js';
import { athletePage, historyPage } from './ui/history.js';

let message = ''; // shown once, on the home screen
let showNewPictures = null; // set while a review is on screen

function afterCamera(session, text = '') {
  if (!session) message = text;
  // Ended with the back gesture, the camera has already left the history.
  go(session ? `#/review/${encodeURIComponent(session.id)}` : '#/', { replace: here() === '#/camera' });
  if (session && text) toast(text);
}

const camera = (session) => {
  mark('#/camera');
  startCamera({ session, onDone: afterCamera, onPictures: () => showNewPictures?.() });
};
const file = (f) => {
  mark('#/camera');
  readVideo(f, { onDone: afterCamera });
};

function route() {
  // The back gesture during a session ends it and lands on its review.
  if (cameraRunning()) { finish(); return; }
  if (reading()) { cancelReading(); return; }
  hideToast(); // its Undo belongs to the screen being left
  $$('dialog[open]').forEach((d) => d.close());
  const [, name, arg = ''] = here().split('/').map(decodeURIComponent);
  showNewPictures = null;
  if (name === 'review') showNewPictures = reviewPage(arg, { onMore: camera });
  else if (name === 'history') historyPage();
  else if (name === 'athlete') athletePage(arg);
  else {
    homePage({ message, onCamera: () => camera(), onFile: file });
    message = '';
    updateIfWaiting();
    registration?.update().catch(() => { /* offline */ });
  }
}

// ---- offline copy, and updates: a new version waits until the home screen is showing
let waiting = null, registration = null;
function updateIfWaiting() {
  if (!waiting || cameraRunning() || reading()) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  waiting.postMessage('use-now');
  waiting = null;
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    registration = reg;
    const ready = (sw) => {
      if (!navigator.serviceWorker.controller) return; // first visit: nothing to replace
      waiting = sw;
      if (here() === '#/' && document.visibilityState === 'visible' && !document.querySelector('dialog[open]')) updateIfWaiting();
    };
    if (reg.waiting) ready(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      sw?.addEventListener('statechange', () => { if (sw.state === 'installed') ready(sw); });
    });
  }).catch(() => { /* works without, but not offline */ });
}

onRoute(route);
route();
