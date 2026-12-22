#!/usr/bin/env node
// Video -> pose trace. Runs the app's own pose model over every frame of a clip and writes
// where the joints were: no picture, no face, no names. The average colour
// of shirt and shorts is kept, to tell athletes apart. A trace can be scored with
// tools/bench.mjs again and again without re-reading the video.
//
//   node tools/extract-trace.mjs clip.mov --athletes 3 [--out clip.trace.json.gz]

import { basename } from 'node:path';
import { launch, playable, serve } from './browser.mjs';
import { packTrace, writeTrace } from './run-trace.mjs';

export async function extractTrace(file, { athletes = 1, onProgress } = {}) {
  const site = await serve({ '__clip.webm': playable(file) });
  const browser = await launch();
  try {
    const page = await browser.newPage();
    if (onProgress) await page.exposeFunction('__progress', onProgress);
    await page.goto(`${site.url}tools/blank.html`);
    const seen = await page.evaluate(async (n) => {
      const [{ createPoseTracker }, { VideoSource }, { Looks }] = await Promise.all([import('/src/pose.js'), import('/src/capture.js'), import('/src/looks.js')]);
      const pose = await createPoseTracker({ numPoses: n });
      const v = document.querySelector('video'), src = new VideoSource(v);
      const blob = await (await fetch('/__clip.webm')).blob();
      const info = await src.openFile(blob);
      const frames = [], colours = new Looks();
      await new Promise((done) => {
        v.addEventListener('ended', done, { once: true });
        src.start((video, t) => {
          const { poses } = pose.detect(video, t);
          frames.push({ t, poses, looks: colours.sample(video, poses) });
          if (frames.length % 30 === 0) window.__progress?.(t, v.duration);
        });
      });
      return { fps: src.fps, aspect: info.aspect, athletes: n, frames };
    }, athletes);
    return packTrace(seen);
  } finally { await browser.close(); site.close(); }
}

if (process.argv[1]?.endsWith('extract-trace.mjs')) {
  const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
  const file = args[0];
  if (!file || file.startsWith('--')) { console.error('Usage: node tools/extract-trace.mjs clip.mov --athletes 3 [--out clip.trace.json.gz]'); process.exit(1); }
  const out = opt('out', `${basename(file).replace(/\.\w+$/, '')}.trace.json.gz`);
  const trace = await extractTrace(file, { athletes: Number(opt('athletes', 1)), onProgress: (t, d) => process.stderr.write(`\r${t.toFixed(1)} / ${d.toFixed(1)} s `) });
  writeTrace(out, trace);
  console.error(`\n${out}: ${trace.frames.length} frames at ${trace.fps} fps`);
}
