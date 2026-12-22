// Shared by the command-line tools: a small static server for the app, a browser to run it
// in, and video conversion for browsers that cannot play iPhone clips.

import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync, mkdtempSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.webm': 'video/webm', '.mp4': 'video/mp4', '.mov': 'video/quicktime',
};

// Serves the app, and any extra files by name: serve({ 'clip.webm': '/abs/clip.webm' }).
export function serve(extra = {}, port = 0, root = ROOT) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const name = path.slice(1);
    const file = Object.hasOwn(extra, name) ? extra[name] : join(root, normalize(path === '/' ? '/index.html' : path));
    if ((!Object.hasOwn(extra, name) && !file.startsWith(root)) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
    const { size } = statSync(file), head = { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache' };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (range) { // needed to seek in a video
      const from = Number(range[1]), to = range[2] ? Number(range[2]) : size - 1;
      res.writeHead(206, { ...head, 'content-range': `bytes ${from}-${to}/${size}`, 'content-length': to - from + 1 });
      createReadStream(file, { start: from, end: to }).pipe(res);
    } else {
      res.writeHead(200, { ...head, 'content-length': size });
      createReadStream(file).pipe(res);
    }
  });
  return new Promise((ok) => { server.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })); });
}

// Playwright is not a dependency of the app, so it is looked for wherever it is installed.
export function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const places = [undefined, process.env.NODE_PATH];
  try { places.push(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()); } catch { /* no npm */ }
  for (const p of places) for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
    try { return require(p ? join(p, name) : name); } catch { /* next */ }
  }
  throw new Error('Playwright is needed to run a video: npm install --no-save playwright && npx playwright install chromium');
}

export const launch = (options = {}) => loadPlaywright().chromium.launch({
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', ...(options.args || [])], ...options.launch,
});

const has = (cmd) => spawnSync(cmd, ['-version'], { stdio: 'ignore' }).status === 0;

export function probe(file) {
  if (!has('ffprobe')) return null;
  const out = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,avg_frame_rate,r_frame_rate,width,height,nb_frames', '-of', 'json', file], { encoding: 'utf8' }));
  const s = out.streams[0], [a, b] = s.avg_frame_rate.split('/').map(Number);
  return { codec: s.codec_name, fps: b ? a / b : NaN, width: s.width, height: s.height };
}

// The open-source browser cannot play H.264 or HEVC, which is what phones record. Such clips
// are converted to VP8 first: every frame is kept and each keeps its time.
export function playable(file) {
  const info = probe(file);
  if (!info || ['vp8', 'vp9', 'av1'].includes(info.codec)) return file;
  if (!has('ffmpeg')) throw new Error(`${basename(file)} is ${info.codec}: install ffmpeg so it can be converted`);
  const out = join(mkdtempSync(join(tmpdir(), 'jump-')), `${basename(file).replace(/\.\w+$/, '')}.webm`);
  const long = Math.max(info.width, info.height);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-an', '-fps_mode', 'passthrough',
    ...(long > 1280 ? ['-vf', info.width >= info.height ? 'scale=1280:-2' : 'scale=-2:1280'] : []),
    '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '8M', '-g', '15', '-pix_fmt', 'yuv420p', out], { stdio: ['ignore', 'ignore', 'inherit'] });
  return out;
}
