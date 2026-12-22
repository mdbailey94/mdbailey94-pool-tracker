// Levels the picture. The phone leans back to look up at the athletes, which squeezes the
// top of the picture: someone rising at a steady speed seems to slow down, and their feet
// seem to rise further than their hips, as if the knees were tucked. Undoing the lean
// removes that. Pure: no DOM.
//
// With the camera leaning back by `tilt` and turned by `roll` (positive when the picture's
// right edge is the higher one), every picture point is
// a ray; turning the rays back to a level camera is exact, whatever the distance.

const RAD = Math.PI / 180;

// Angle of view across the long side of the picture, in degrees, in video mode. Phones do
// not report it. Being 10 degrees out changes a height by a few millimetres.
export const LONG_VIEW = { front: 68, standard: 66, wide: 100 };

// Focal length in units of the picture's height.
export function focalLength(aspect, longView = LONG_VIEW.standard) {
  return Math.max(1, aspect) / (2 * Math.tan((longView * RAD) / 2));
}

// Landmarks {x, y, visibility} in fractions of the picture -> the same points as a level
// camera would see them. Both axes come out in units of the picture's height, y downward.
export function levelPose(P, { aspect = 1, tilt = 0, roll = 0, focal = focalLength(aspect) } = {}) {
  const ct = Math.cos(tilt * RAD), st = Math.sin(tilt * RAD), cr = Math.cos(roll * RAD), sr = Math.sin(roll * RAD);
  return P.map((p) => {
    const a = (p.x - 0.5) * aspect, b = 0.5 - p.y; // right and up from the centre
    const u = a * cr - b * sr, v = b * cr + a * sr;
    const forward = focal * ct - v * st, up = v * ct + focal * st;
    const k = focal / Math.max(0.05 * focal, forward);
    return { x: 0.5 * aspect + u * k, y: 0.5 - up * k, visibility: p.visibility };
  });
}

// No motion sensor (a recorded clip, or permission refused): the lean is estimated from the
// athletes. Standing, the ear-to-hip distance is about 0.76 of hip-to-foot, whoever it is;
// the lean shrinks it. Bodies differ, so the answer is pulled towards a typical setup.
// The model's idea of a hip and a heel varies with clothes and stance, so one body alone
// says little (sd 14 degrees).
const PROPORTION = 0.76, PRIOR = { tilt: 10, sd: 7 }, BODY_SD = 14;

export function estimateTilt(poses, { aspect = 1, focal = focalLength(aspect) } = {}) {
  const each = [];
  for (const P of poses) {
    if (Math.max(P[7].visibility, P[8].visibility) < 0.5) continue;
    let best = null;
    for (let tilt = -20; tilt <= 45; tilt += 1) {
      const L = levelPose([P[7], P[8], P[23], P[24], P[29], P[30], P[31], P[32]], { aspect, tilt, focal });
      const ear = (L[0].y + L[1].y) / 2, hip = (L[2].y + L[3].y) / 2, foot = Math.max(L[4].y, L[5].y, L[6].y, L[7].y);
      const off = Math.abs((hip - ear) / (foot - hip) - PROPORTION);
      if (!best || off < best.off) best = { tilt, off };
    }
    if (best) each.push(best.tilt);
  }
  if (!each.length) return PRIOR.tilt;
  const mean = each.reduce((a, b) => a + b, 0) / each.length;
  const w = each.length / BODY_SD ** 2, w0 = 1 / PRIOR.sd ** 2;
  return Math.max(0, (mean * w + PRIOR.tilt * w0) / (w + w0));
}
