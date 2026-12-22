// Jump Height: which screen is showing, and how one leads to the next.

import { $$, hideToast, toast } from './ui/dom.js';
import { here, leaveCamera, mark, onRoute } from './ui/route.js';
import { homePage } from './ui/home.js';
import { cameraRunning, finish, startCamera } from './ui/camera.js';
import { cancelReading, readVideo, reading } from './ui/reader.js';
import { reviewPage } from './ui/review.js';
import { athletePage, historyPage } from './ui/history.js';

let message = null; // { title, text }: shown once, on the home screen
let later = ''; // said once the next screen is showing
let showNewPictures = null; // set while a review is on screen

// text: what to say about it; without a session, why there is none: { title, text }.
function afterCamera(session, text = null) {
  if (!session) message = text;
  later = session && text;
  leaveCamera(session ? `#/review/${encodeURIComponent(session.id)}` : '#/');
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
  $$('dialog[open]').forEach((d) => d.close());
  hideToast(); // its Undo belongs to the screen being left
  const [, name, arg = ''] = here().split('/').map(decodeURIComponent);
  showNewPictures = null;
  if (name === 'review') showNewPictures = reviewPage(arg, { onMore: camera });
  else if (name === 'history') historyPage();
  else if (name === 'athlete') athletePage(arg);
  else {
    homePage({ message, onCamera: () => camera(), onFile: file });
    message = null;
    updateIfWaiting();
    registration?.update().catch(() => { /* offline */ });
  }
  if (later) toast(later);
  later = '';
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
