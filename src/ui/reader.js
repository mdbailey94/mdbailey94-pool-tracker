// Measures a recorded video: every frame is read, then the whole clip is judged at once.

import { $ } from './dom.js';
import { camera, closeStage, draw, openStage, shapeStage, video, wait } from './stage.js';
import { VideoSource, keepAwake } from '../capture.js';
import { saveClip } from '../clips.js';
import { Engine } from '../engine.js';
import { LONG_VIEW } from '../level.js';
import { Looks } from '../looks.js';
import { dropModel, loadModel } from '../model.js';
import { WINDOW, cutFromVideo } from '../replay.js';
import { Session } from '../session.js';
import { newSession, persist, settings, tidyClips } from '../state.js';

const NOTHING_FOUND = { title: 'No jump was found in that video', text: 'Film from the front, with a moment of standing still first. Feet and hips must be in view throughout.' };

const source = new VideoSource(video);
let cancel = null;

// onDone(session | null, message): see cameraMessage
export async function readVideo(file, { onDone }) {
  let stopped = false;
  const n = settings.athletes, release = await keepAwake();
  const end = (session, message) => { cancel = null; source.close(); release(); closeStage(); onDone(session, message); };
  cancel = () => { stopped = true; end(null); };
  camera.style.setProperty('--p', 0);
  openStage('reading');
  $('#slabs').innerHTML = $('#tags').innerHTML = '';
  $('#camera-go').textContent = 'Cancel';
  $('#guide').innerHTML = $('#guide').dataset.kind = '';
  $('#camera-note').textContent = 'Opening the video';
  wait('Opening the video');
  try {
    const [info, model] = await Promise.all([source.openFile(file), loadModel(n)]);
    if (stopped) return;
    shapeStage(info.aspect, false);
    wait('');
    const engine = new Engine({ athletes: n, aspect: info.aspect, longView: LONG_VIEW.standard, recording: true }), looks = new Looks();
    await new Promise((ok, no) => {
      video.addEventListener('ended', ok, { once: true });
      let k = 0;
      source.start((v, t) => {
        try {
          const { poses } = model.detect(v, t);
          const { slots } = engine.frame({ t, poses, looks: k++ % 3 && !engine.wantsLooks ? null : looks.sample(v, poses) });
          draw(slots, null, false);
          camera.style.setProperty('--p', Math.min(1, t / (v.duration || 1)));
          $('#camera-note').innerHTML = `Reading the video, ${Math.round((100 * t) / (v.duration || 1))}%<small>${source.fps ? `${source.fps} frames a second. ` : ''}Keep this page open</small>`;
        } catch (e) { dropModel(); no(e); }
      });
    });
    if (stopped) return;
    const { rate, jumps } = engine.analyse();
    if (!jumps.length) { end(null, NOTHING_FOUND); return; }
    const session = newSession(n), start = Date.now();
    session.fps = source.fps * rate;
    const found = jumps.map((j) => ({ j, rec: Session.record(j, { at: start + Math.round(j.takeoffT * 1000), offsetM: settings.offset }) }));
    found.forEach(({ rec }) => session.add(rec));
    if (settings.replays) {
      for (const [i, { j, rec }] of found.entries()) {
        if (stopped) break;
        wait(`Making replays, ${i + 1} of ${found.length}`, i / found.length);
        const box = engine.box(j.athlete, (j.takeoffT - WINDOW.before) * rate, (j.landingT + WINDOW.after) * rate);
        const clip = await cutFromVideo(source, j, box, rate).catch(() => null);
        if (clip) await saveClip(rec.id, session.id, clip);
      }
    }
    if (stopped) return;
    persist(session); // the review says so if there was no room
    end(session, rate > 1 ? `Slow motion found: played ${rate} times slower than real life` : '');
    tidyClips();
  } catch (e) {
    if (!stopped) end(null, { title: 'That video could not be read', text: e?.message || 'Try another one, or record it again.' });
  }
}

export const cancelReading = () => cancel?.();
$('#camera-go').addEventListener('click', cancelReading); // it says Cancel while a video is read
export const reading = () => Boolean(cancel);
