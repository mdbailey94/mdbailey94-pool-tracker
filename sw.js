// Offline support. Every app file is stored when a version is installed and served from
// there, so the app opens at once and files of two versions never mix. The new version
// takes over when the app says so (see src/app.js), never in the middle of a session.
//
// BUILD is stamped when the site is published (see .github/workflows/ci.yml). While it says
// 'dev' the network comes first, so that changes show up during development.
const BUILD = 'dev';
const PREFIX = 'jump-height-';
const CACHE = `${PREFIX}app-${BUILD}`;
// Named after the vendored MediaPipe version: change it whenever those files change, so an
// old bundle is never served alongside a new wasm or model.
const VENDOR_CACHE = `${PREFIX}mediapipe-0.10.14`;
const ASSETS = [
  './', 'index.html', 'app.css', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  ...['app', 'capture', 'clips', 'clock', 'contact', 'engine', 'format', 'identity', 'jump', 'level', 'looks', 'model', 'pose', 'replay', 'session', 'setup', 'sound', 'state', 'store', 'trend',
    'ui/art', 'ui/camera', 'ui/chart', 'ui/dom', 'ui/history', 'ui/home', 'ui/jump-sheet', 'ui/motion', 'ui/names', 'ui/reader', 'ui/replay-view', 'ui/review', 'ui/route', 'ui/settings', 'ui/stage'].map((f) => `src/${f}.js`),
  ...['barlow-latin-500', 'barlow-latin-700', 'barlow-condensed-latin-600', 'barlow-condensed-latin-700'].map((f) => `vendor/fonts/${f}-normal.woff2`),
];
// The pose model is large and never changes for a given version: stored once, kept across updates.
const VENDOR = 'vendor/mediapipe/';
const VENDOR_FILES = ['vision_bundle.mjs', 'vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'pose_landmarker_lite.task'].map((f) => VENDOR + f);

const abs = (p) => new URL(p, self.registration.scope).href;

self.addEventListener('install', (e) => {
  // All or nothing: with a file missing, the version already in use stays.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((url) => new Request(abs(url), { cache: 'reload' })))));
});

self.addEventListener('message', (e) => { if (e.data === 'use-now') self.skipWaiting(); });

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // Cache Storage is shared by every app on this address (all of a user's GitHub Pages
      // sites), so only this app's own old caches are removed.
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith(PREFIX) && k !== CACHE && k !== VENDOR_CACHE)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(storeModel),
  );
});

// Fetches the model files in the background, one at a time, so the app works offline even
// if the camera was never opened. Whatever fails is tried again on the next start.
async function storeModel() {
  try {
    const c = await caches.open(VENDOR_CACHE);
    for (const f of VENDOR_FILES) {
      if (await c.match(abs(f))) continue;
      try {
        const res = await fetch(abs(f));
        if (res.ok) await c.put(abs(f), res);
      } catch { /* next start */ }
    }
  } catch { /* no storage */ }
}

async function model(request, url) {
  const cached = await caches.match(url.href, { ignoreSearch: true });
  if (cached) return cached;
  const res = await fetch(request);
  if (res.status === 200) {
    const copy = res.clone();
    caches.open(VENDOR_CACHE).then((c) => c.put(url.href, copy)).catch(() => { /* full */ });
  }
  return res;
}

async function app(request, url) {
  const c = await caches.open(CACHE), stored = () => c.match(url.origin + url.pathname);
  if (BUILD !== 'dev') return (await stored()) || fetch(request);
  try { return await fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }); } catch { return (await stored()) || Response.error(); }
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith(url.pathname.includes(`/${VENDOR}`) ? model(e.request, url) : app(e.request, url));
});
