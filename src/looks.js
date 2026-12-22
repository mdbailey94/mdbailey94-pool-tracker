// What each athlete is wearing, as a few average colours, and how bright the scene is.
// Read from a tiny copy of the picture that is thrown away at once.

const W = 160;

export class Looks {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.light = NaN; // mean brightness, 0 to 255
  }

  // Shirt and shorts colours (0..1) for each body, or null where they cannot be seen.
  sample(video, poses) {
    const H = Math.max(1, Math.round((W * video.videoHeight) / video.videoWidth));
    if (this.canvas.width !== W || this.canvas.height !== H) Object.assign(this.canvas, { width: W, height: H });
    this.ctx.drawImage(video, 0, 0, W, H);
    const { data } = this.ctx.getImageData(0, 0, W, H);
    let sum = 0;
    for (let i = 0; i < data.length; i += 64) sum += 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
    this.light = sum / (data.length / 64);
    const patch = (x, y, r) => {
      const c = [0, 0, 0];
      let n = 0;
      for (let v = Math.round(y * H) - r; v <= Math.round(y * H) + r; v++) for (let u = Math.round(x * W) - r; u <= Math.round(x * W) + r; u++) {
        if (u < 0 || v < 0 || u >= W || v >= H) continue;
        const k = 4 * (v * W + u);
        for (let d = 0; d < 3; d++) c[d] += data[k + d] / 255;
        n++;
      }
      return n ? c.map((v) => v / n) : null;
    };
    return poses.map((P) => {
      const at = (i, j, f) => ({ x: P[i].x + f * (P[j].x - P[i].x), y: P[i].y + f * (P[j].y - P[i].y) });
      const mid = (a, b) => [(a.x + b.x) / 2, (a.y + b.y) / 2];
      const shirt = patch(...mid(at(11, 23, 0.45), at(12, 24, 0.45)), 2);
      const left = patch(...Object.values(at(23, 25, 0.35)), 1), right = patch(...Object.values(at(24, 26, 0.35)), 1);
      return shirt && left && right ? [...shirt, ...left.map((v, d) => (v + right[d]) / 2)] : null;
    });
  }
}
