// Pose tracking for Jump Height: MediaPipe PoseLandmarker (lite), run on the
// live <video> element. Everything loads from ../vendor/mediapipe/ (no CDN).

const BASE = new URL('../vendor/mediapipe/', import.meta.url).href;

// Standard BlazePose skeleton as landmark index pairs (hardcoded so this
// export is synchronous and doesn't pull the 100s-of-KB bundle at import time).
export const POSE_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 8], [9, 10],
  [11, 12], [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  [11, 23], [12, 24], [23, 24], [23, 25], [24, 26], [25, 27], [26, 28],
  [27, 29], [28, 30], [29, 31], [30, 32], [27, 31], [28, 32],
];

// Only the legs are measured. Landmark indices per side: hip, knee, ankle, heel, toe.
const LEGS = { L: [23, 25, 27, 29, 31], R: [24, 26, 28, 30, 32] };
const MIN_VIS = 0.5; // the better-seen leg's ankle, heel and toe must be at least this visible
// Side-on, the far leg is hidden behind the near one for much of a jump. The model
// still places it sensibly, so it is accepted at a much lower visibility; below this
// the near leg stands in for it.
const FAR_VIS = 0.15;
// Shoulder-to-ankle length is about 1.6 x thigh + shank. The detector scales its
// thresholds by the former; measuring it from the leg means the upper body is not needed.
const BODY_PER_LEG = 1.6;
const NONE = { footL: NaN, footR: NaN, hipY: NaN, bodyLen: NaN, headY: NaN, stretch: NaN, visible: false };

// Height of the head in the picture: the midpoint of the ears, a fixed point on the
// skull that barely moves when the face turns. Optional: NaN when the head is out of
// the picture or not clearly seen (the legs alone are enough to time a jump).
function headHeight(P, raw) {
  const l = P[7], r = P[8];
  if (!l || !r || Math.max(l.visibility, r.visibility) < MIN_VIS) return NaN;
  const seen = (raw[7].y + raw[8].y) / 2;
  return seen > 0.01 && seen < 0.99 ? (l.y + r.y) / 2 : NaN;
}

// Landmarks (33 x {x, y, visibility}, normalised to the frame) -> the detector's
// sample. y is normalised to frame height, increasing downward; aspect = width / height.
// raw: the same landmarks before the picture was levelled (see level.js), used to tell
// whether the feet are in the picture. Pure, so it can be tested without a browser.
export function legSample(P, aspect = 1, raw = P) {
  if (!P) return { ...NONE };
  const leg = (side) => {
    const [hip, knee, ankle, heel, toe] = LEGS[side].map((i) => P[i]);
    const dist = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
    return {
      vis: Math.min(ankle.visibility, heel.visibility, toe.visibility),
      inFrame: [LEGS[side][3], LEGS[side][4]].every((i) => raw[i].x >= 0 && raw[i].x <= 1 && raw[i].y >= 0 && raw[i].y <= 1),
      // The toes leave the floor last and touch it first. The heel lifts sooner, and seen from
      // behind it is the lowest point of the foot in the picture: timing by whichever is lower
      // read jumps filmed from behind 5 to 10 cm too high.
      foot: toe.y,
      point: toe.y - heel.y, // how far the heel is above the toes: more when the foot points down
      len: dist(hip, knee) + dist(knee, ankle), // unchanged by bending the knee
      reach: dist(hip, ankle), // shorter than len when the knee is bent
    };
  };
  const l = leg('L'), r = leg('R');
  const best = l.vis >= r.vis ? l : r, other = best === l ? r : l;
  const otherOk = other.vis >= FAR_VIS && other.inFrame;
  return {
    footL: l === best || otherOk ? l.foot : best.foot,
    footR: r === best || otherOk ? r.foot : best.foot,
    pointL: l === best || otherOk ? l.point : best.point,
    pointR: r === best || otherOk ? r.point : best.point,
    hipY: (P[23].y + P[24].y) / 2,
    headY: headHeight(P, raw),
    stretch: best.len > 0 ? best.reach / best.len : NaN, // 1 = leg straight; lower = knee bent
    bodyLen: BODY_PER_LEG * best.len,
    visible: best.vis >= MIN_VIS && best.inFrame && Math.max(P[23].visibility, P[24].visibility) >= MIN_VIS,
  };
}

// numPoses: how many bodies to look for (one per athlete).
export async function createPoseTracker({ numPoses = 1 } = {}) {
  // Dynamic import keeps the heavy bundle off the app's startup path.
  const { PoseLandmarker } = await import(`${BASE}vision_bundle.mjs`);
  // Built by hand: FilesetResolver may pick the no-SIMD build, which we don't ship.
  const fileset = { wasmLoaderPath: `${BASE}vision_wasm_internal.js`, wasmBinaryPath: `${BASE}vision_wasm_internal.wasm` };
  const make = (delegate) => PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: `${BASE}pose_landmarker_lite.task`, delegate },
    runningMode: 'VIDEO',
    numPoses,
  });
  let landmarker, delegate = 'GPU';
  try {
    landmarker = await make('GPU');
  } catch (e) {
    console.warn('Pose GPU delegate unavailable, using CPU:', e?.message ?? e);
    delegate = 'CPU';
    landmarker = await make('CPU');
  }

  // One practice run on a blank picture: the first inference compiles the graphics
  // programs, which takes seconds on a phone. Done here, while the model is loaded in the
  // background, it does not hold up the first real frame.
  try {
    const blank = document.createElement('canvas');
    blank.width = 256; blank.height = 144;
    const g = blank.getContext('2d');
    g.fillStyle = '#777'; g.fillRect(0, 0, blank.width, blank.height);
    landmarker.detectForVideo(blank, 0);
  } catch { /* a warm-up only */ }
  let lastMs = 0, offset = 0;

  // t in seconds. y values are returned raw: no temporal smoothing, because
  // filtering would lag/blur the takeoff and landing edges the jump timing uses.
  function detect(video, t) {
    // detectForVideo requires strictly increasing timestamps.
    // When time restarts (a file run again, a camera flip), shift the clock
    // forward so stamps keep their true spacing; the model's tracking uses it.
    let ms = Math.round(t * 1000) + offset;
    if (ms < lastMs - 100) { offset += lastMs + 1000 - ms; ms = lastMs + 1000; }
    ms = Math.max(ms, lastMs + 1);
    lastMs = ms;
    const found = landmarker.detectForVideo(video, ms).landmarks || [];
    return { poses: found.map((lm) => lm.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility ?? 0 }))) };
  }

  return { detect, close: () => landmarker.close(), delegate };
}
