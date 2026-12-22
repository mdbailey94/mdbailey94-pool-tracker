// The pose model, started once and kept. It takes seconds to start, so that happens in the
// background while the first screen is up, and again only when the number of athletes changes.

let tracker = null, forCount = 0, starting = null;

export function loadModel(n) {
  if (forCount === n && (tracker || starting)) return tracker ? Promise.resolve(tracker) : starting;
  const old = tracker;
  tracker = null;
  forCount = n;
  const mine = (async () => {
    const { createPoseTracker } = await import('./pose.js');
    try { old?.close(); } catch { /* already gone */ }
    const made = await createPoseTracker({ numPoses: n });
    if (starting !== mine) { made.close(); return loadModel(forCount || n); } // the number changed meanwhile
    tracker = made;
    starting = null;
    return made;
  })();
  starting = mine;
  mine.catch(() => { if (starting === mine) { starting = null; forCount = 0; } });
  return mine;
}

// Throws the model away, for when it has stopped working.
export function dropModel() {
  try { tracker?.close(); } catch { /* it is broken */ }
  tracker = starting = null;
  forCount = 0;
}

let timer;
export function warmModel(n) {
  clearTimeout(timer);
  timer = setTimeout(() => loadModel(n).catch(() => { /* tried again on Start */ }), 300);
}

// Whether the model's files are already on this phone.
export async function modelStored() {
  try {
    const base = new URL('../vendor/mediapipe/', import.meta.url).href;
    const hits = await Promise.all(['vision_wasm_internal.wasm', 'pose_landmarker_lite.task'].map((f) => caches.match(base + f)));
    return hits.every(Boolean);
  } catch { return false; }
}
