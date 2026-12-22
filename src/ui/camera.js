// Setup and Live. The same camera runs through both, and jumps are counted from the moment
// the athletes are in place, so an eager first jump is never lost.

import { $, $$, esc, hideToast, ICONS } from './dom.js';
import { guideArt } from './art.js';
import { POP, arrive, carry, play, reshape } from './motion.js';
import { camera, closeStage, draw, openStage, setStage, shapeStage, video, wait } from './stage.js';
import { VideoSource, keepAwake } from '../capture.js';
import { Engine } from '../engine.js';
import { LONG_VIEW } from '../level.js';
import { Looks } from '../looks.js';
import { dropModel, loadModel, modelStored } from '../model.js';
import { ReplayBuffer, WINDOW } from '../replay.js';
import { saveClip } from '../clips.js';
import { cameraElevation, errorAt, facing, horizonTilt, phoneIssues, placementHint } from '../setup.js';
import { Session, needsCheck, shownHeight, summary } from '../session.js';
import { playJump, playReady, primeSound } from '../sound.js';
import { height } from '../format.js';
import { askToKeep, newSession, persist, settings, tidyClips } from '../state.js';
import { openSettings } from './settings.js';

const READY_HOLD = 1.2; // s everyone must be well placed before Live starts by itself
const CURTAIN = 0.5; // s "In the air" stays up after landing, while the jump is being worked out

const source = new VideoSource(video);
let run = null; // the session being measured
let leave = () => {}, picturesSaved = () => {}; // see startCamera

export const cameraRunning = () => Boolean(run);

// Must be called from a tap: sound, the motion sensor and full screen all need one.
// onDone(session | null, message): the camera is off. onPictures: its last replays are saved.
export async function startCamera({ session = null, onDone, onPictures = () => {} }) {
  if (run) return;
  leave = onDone;
  picturesSaved = onPictures;
  primeSound();
  watchTilt();
  goFullScreen();
  hideToast();
  const n = session?.athletes ?? settings.athletes;
  run = { session: session || newSession(n), n, began: performance.now(), engine: null, ready: new Array(n).fill(false), readySince: null, pending: [], frames: 0, landed: [], latest: null };
  run.hurry = new Promise((ok) => { run.stopWaiting = ok; }); // when the session ends, so does any wait for a replay
  openStage('setup');
  buildTags(n);
  arrive($$('.tag'));
  askToFinish(false);
  $('#camera-go').textContent = 'Start';
  guide(turned() ? 'turn' : 'place');
  loadModel(n).catch(() => { /* reported by connect */ });
  await connect();
}

// Opens the camera and starts measuring. Runs again when the camera is changed, even while
// it was still starting: the latest call wins.
async function connect() {
  const mine = run, turn = mine.turn = (mine.turn || 0) + 1, stale = () => run !== mine || mine.turn !== turn;
  try {
    note('Starting the camera');
    const { aspect } = await source.openCamera({ facing: settings.facing, wide: settings.wide });
    if (stale()) return;
    shapeStage(aspect, mirrored());
    if (!mine.pose) {
      note('Starting the tracking');
      modelStored().then((yes) => { if (!yes && !stale() && !mine.pose) wait('Getting the tracking model. This happens once and needs a connection'); });
      mine.pose = await loadModel(mine.n);
      if (stale()) return;
      wait('');
    }
    if (!mine.release) {
      const release = await keepAwake();
      if (run !== mine) { release(); return; }
      mine.release = release;
      if (stale()) return;
    }
    beginTracking(aspect);
  } catch (e) {
    if (!stale()) giveUp(cameraMessage(e));
  }
}

// Ends the session early, keeping what has been counted.
function giveUp(message) {
  const { session } = run;
  stopCamera();
  leave(session.jumps.length ? session : null, session.jumps.length ? message.title : message);
}

const mirrored = () => settings.facing === 'user';
const lensView = () => (settings.facing === 'user' ? LONG_VIEW.front : source.lens === 'wide' ? LONG_VIEW.wide : LONG_VIEW.standard);

function beginTracking(aspect) {
  run.engine = new Engine({ athletes: run.n, aspect, mirrored: mirrored(), longView: lensView(), lockWhenSeen: camera.dataset.stage === 'live' });
  run.aspect = aspect;
  run.looks = new Looks();
  run.replay = null;
  run.looksAt = run.readySince = null; // the new picture may run on another clock
  run.landed = [];
  source.start(onFrame);
}

// ---- every frame

function onFrame(v, t) {
  if (!run?.engine) return;
  const aspect = v.videoWidth / v.videoHeight;
  if (Math.abs(aspect - run.aspect) > 0.02) { // the phone was turned
    shapeStage(aspect, mirrored());
    source.stop();
    beginTracking(aspect);
    return;
  }
  const { engine } = run;
  let poses;
  try { ({ poses } = run.pose.detect(v, t)); } catch (e) { fail(e); return; }
  if (settings.replays) (run.replay ??= new ReplayBuffer()).add(v, t); else run.replay = null;
  let looks = null;
  if (engine.wantsLooks || run.looksAt == null || t - run.looksAt >= 0.2) { looks = run.looks.sample(v, poses); run.looksAt = t; }
  const lean = tilt && { tilt: tilt.elevation, roll: mirrored() ? -tilt.roll : tilt.roll };
  const { slots, jumps } = engine.frame({ t, poses, looks, ...lean });
  run.frames += 1;
  run.t = t;
  if (run.frames === 1) run.startupMs = Math.round(performance.now() - run.began);
  jumps.forEach((j) => count(j, t));
  if (camera.dataset.stage === 'setup') setupFrame(slots, t); else liveFrame(slots, t);
  if (!(performance.now() - run.noteAt < 400)) { run.noteAt = performance.now(); phoneNote(); }
}

function fail(e) {
  console.error(e);
  dropModel(); // it may be broken for good: the next start makes a new one
  giveUp({ title: 'Tracking stopped unexpectedly', text: 'Start again to carry on.' });
}

// ---- setup

function buildTags(n) {
  $('#tags').innerHTML = Array.from({ length: n }, (_, i) => `<div class="tag a${i}"><div class="tag-in"><i></i><span></span></div><b>${i + 1}</b></div>`).join('');
}

const SIGNS = { 'Step in': 'onto', 'Step back': 'up', 'Come closer': 'down', 'Move in': 'right', 'Spread out': 'apart', 'Show your feet': 'feet', 'Hold still': 'still', Ready: 'tick' };

function setupFrame(slots, t) {
  const hints = slots.map((s, i) => placementHint(s, slots.filter((_, k) => k !== i), run.aspect));
  run.ready = slots.map((s, i) => !hints[i] && (s.status === 'ready' || s.status === 'airborne'));
  draw(slots, run.ready, mirrored());
  $$('.tag').forEach((tag, i) => {
    const text = hints[i] || (run.ready[i] ? 'Ready' : 'Hold still');
    const sign = text === 'Move in' && slots[i].body.x > run.aspect / 2 ? 'left' : SIGNS[text]; // towards the middle
    if (tag.dataset.text === text && tag.dataset.sign === sign) return;
    Object.assign(tag.dataset, { text, sign });
    const words = text.split(' ').length;
    tag.classList.toggle('one', words === 1);
    tag.classList.toggle('three', words === 3);
    $('span', tag).textContent = text;
    $('i', tag).innerHTML = ICONS[sign];
    if (run.ready[i] !== tag.classList.contains('ok')) {
      tag.classList.toggle('ok', run.ready[i]);
      if (run.ready[i]) play(tag, { transform: ['scale(.9)', 'none'] }, { duration: 520, easing: POP });
    } else play($('.tag-in', tag), [{ transform: 'translateY(20%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220 });
  });
  const all = run.ready.every(Boolean) && run.poor !== true;
  if (all !== camera.classList.contains('counting')) { // the bar fills while the start is near
    camera.classList.toggle('counting', all);
    run.noteAt = undefined;
  }
  if (!all) run.readySince = null;
  else {
    run.readySince ??= t;
    if (t - run.readySince > READY_HOLD) goLive();
  }
}

function goLive() {
  if (camera.dataset.stage === 'live') return;
  run.engine?.lock();
  run.startElevation = tilt?.elevation;
  camera.classList.remove('counting');
  carry($$('.tag'));
  guide('');
  problem(null);
  reshape($('#stage'), () => setStage('live'));
  run.noteAt = undefined; // say so at once
  $('#camera-go').textContent = 'Finish';
  askToFinish(false);
  buildSlabs();
  arrive($$('.slab'));
  playReady();
}

// ---- live

function buildSlabs() {
  const figure = (name, label) => `<p>${label} <b class="slab-${name}">–</b></p>`;
  $('#slabs').innerHTML = Array.from({ length: run.n }, (_, i) => `
    <div class="slab a${i}"><i class="wave"></i><i class="wave"></i><div class="slab-in">
      <div class="slab-head"><b>${esc(run.session.names[i] || i + 1)}</b><span class="slab-say"></span></div>
      <div class="slab-num none">Jump</div>
      <div class="slab-foot" hidden>${figure('before', 'Before')}${figure('best', 'Best')}${figure('count', 'Jumps')}</div></div>
      <i class="slab-frame"></i><div class="slab-air">${ICONS.up}<span>In the air</span></div></div>`).join('');
  for (let i = 0; i < run.n; i++) renderSlab(i);
}

const say = (kind, icon, text) => `<span class="slab-${kind}">${icon ? ICONS[icon] : ''}${text}</span>`;

function renderSlab(i, fresh) {
  const slab = $('#slabs').children[i];
  if (!slab) return;
  const mine = run.session.of(i), last = mine.at(-1), num = $('.slab-num', slab), show = (j) => height(shownHeight(j), settings.unit);
  if (last) {
    const [whole, part] = show(last).split('.');
    num.className = `slab-num${whole.length > 2 ? ' long' : ''}`;
    num.innerHTML = `${whole}<span>.${part}<small>${settings.unit}</small></span>`;
    $('.slab-foot', slab).hidden = false;
    $$('.slab-foot p', slab).forEach((p, k) => { p.hidden = k < 2 && mine.length < 2; }); // one jump: nothing before it, and it is the best
    if (mine.length > 1) $('.slab-before', slab).textContent = show(mine.at(-2));
    $('.slab-best', slab).textContent = show(summary(mine).best);
    $('.slab-count', slab).textContent = mine.length;
  }
  sayOn(slab, i);
  if (fresh) celebrate(slab, last, isBest(mine));
}

// One thing at a time beside the athlete's name: the one that matters most.
function sayOn(slab, i) {
  const mine = run.session.of(i), last = mine.at(-1);
  $('.slab-say', slab).innerHTML = slab.classList.contains('gone') ? say('gone', 'onto', 'Step in')
    : last && needsCheck(last) ? say('check', 'ask', 'Check later')
      : last && isBest(mine) ? say('new', 'star', 'New best')
        : run.latest === i ? say('latest', '', 'Latest') : '';
  slab.classList.toggle('latest', run.latest === i);
}

// The latest jump beats all the athlete's earlier ones. There must be one to beat that counts.
function isBest(mine) {
  const last = mine.at(-1);
  return !needsCheck(last) && mine.slice(0, -1).some((j) => !needsCheck(j)) && summary(mine).best === last;
}

// The number makes the jump: it crouches, goes up and comes down in the athlete's own flight
// time, and lands with some weight. A wave runs out from where it lands, two for a new best.
function celebrate(slab, jump, best) {
  const air = Math.min(900, jump.flightTime * 1000), crouch = 90, land = 420, total = crouch + air + land, at = (ms) => ms / total;
  const up = 'cubic-bezier(.33,.67,.67,1)', down = 'cubic-bezier(.33,0,.67,.33)';
  play($('.slab-num', slab), [
    { transform: 'scale(1.05, .86)', easing: 'ease-in' },
    { transform: 'none', offset: at(crouch), easing: up },
    { transform: `translateY(-${Math.min(26, 8 + 30 * jump.heightM)}%)`, offset: at(crouch + air / 2), easing: down },
    { transform: 'none', offset: at(crouch + air), easing: 'ease-out' },
    { transform: 'scale(1.045, .92)', offset: at(crouch + air + 80), easing: 'ease-out' },
    { transform: 'scale(.985, 1.02)', offset: at(crouch + air + 210), easing: 'ease-in-out' },
    { transform: 'none' },
  ], { duration: total, easing: 'linear' });
  $$('.wave', slab).slice(0, best ? 2 : 1).forEach((w, i) => play(w, [{ transform: 'scale(.1)', opacity: 0.6 }, { transform: 'scale(1)', opacity: 0 }], { duration: 760, delay: crouch + air + i * 170, easing: 'cubic-bezier(.2,.7,.3,1)' }));
}

// Runs for every frame, so it only touches the page when something has changed.
function liveFrame(slots, t) {
  slots.forEach((s, i) => {
    const slab = $('#slabs').children[i];
    if (!slab) return;
    if (s.status === 'airborne') run.landed[i] = t;
    const air = t - run.landed[i] < CURTAIN, gone = s.status === 'no-person' && !air;
    if (air !== slab.classList.contains('air')) slab.classList.toggle('air', air);
    if (gone !== slab.classList.contains('gone')) { slab.classList.toggle('gone', gone); sayOn(slab, i); }
  });
  draw(slots, null, mirrored());
}

function record(j) {
  const jump = Session.record(j, { offsetM: settings.offset });
  if (run.poor) jump.confidence = 'low';
  return jump;
}

function count(j, t) {
  const jump = record(j);
  run.session.fps = source.clock.fps;
  run.session.add(jump);
  run.full = !persist(run.session);
  if (camera.dataset.stage === 'setup') goLive();
  const best = isBest(run.session.of(j.athlete)), was = run.latest;
  playJump(j.athlete, { doubtful: needsCheck(jump), best });
  run.latest = j.athlete;
  run.landed[j.athlete] = undefined; // the curtain goes: here is the number
  if (was !== null && was !== j.athlete) renderSlab(was);
  renderSlab(j.athlete, true);
  $('#camera-said').textContent = `${run.session.name(j.athlete)}, ${height(shownHeight(jump), settings.unit)} ${settings.unit}${needsCheck(jump) ? ', check later' : best ? ', new best' : ''}`;
  if (run.replay) {
    // The replay runs on a little after landing, so it is cut once that has been filmed.
    const { replay, engine, session, hurry } = run, flip = mirrored();
    const cut = (async () => {
      await Promise.race([hurry, new Promise((ok) => { setTimeout(ok, Math.max(0, (j.landingT + WINDOW.after - t) * 1000 + 60)); })]);
      const clip = await replay.cut(j, engine.box(j.athlete, j.takeoffT - WINDOW.before, j.landingT + WINDOW.after), flip);
      if (clip) await saveClip(jump.id, session.id, clip);
    })().catch((e) => console.warn('Replay:', e));
    run.pending.push(cut);
  }
}

// ---- for the coach: is the phone in a good place, and how exact is it?

const note = (text, detail = '') => { $('#camera-note').innerHTML = `${esc(text)}${detail ? `<small>${esc(detail)}</small>` : ''}`; };
const turned = () => run.n > 1 && (run.aspect ? run.aspect < 1 : matchMedia('(orientation: portrait)').matches);

// The drawing of where everything goes. It gives way to the picture once somebody is there.
function guide(kind) {
  const el = $('#guide');
  if (el.dataset.kind === kind && (!kind || el.dataset.n === String(run.n))) return;
  const change = () => { Object.assign(el.dataset, { kind, n: run.n }); el.innerHTML = guideArt(kind, run.n); camera.classList.toggle('guiding', Boolean(kind)); };
  if (camera.dataset.stage === 'live') change(); else reshape($('#stage'), change);
}

// Too poor to measure: said across the top in place of the athletes' labels.
function problem(issue) {
  const el = $('#problem'), text = issue ? issue.fix : '';
  if (el.dataset.text === text) return;
  el.dataset.text = text;
  el.innerHTML = issue ? `${ICONS.alert}<p>${esc(issue.fix)}<small>${esc(issue.text)}</small></p>` : '';
  if (issue) play(el, { transform: ['translateY(-100%)', 'none'] }, { duration: 460 });
}

function phoneNote() {
  const live = camera.dataset.stage === 'live', fps = run.frames > 40 ? source.clock.fps : NaN;
  const issues = phoneIssues({ fps, elevation: tilt?.elevation, roll: tilt?.roll, light: run.looks.light, startElevation: live ? run.startElevation : NaN });
  const [first] = issues, here = run.ready.filter(Boolean).length, now = performance.now();
  run.poor = first?.level === 'poor';
  const sideOn = run.engine.slots.some((s) => s.body && facing(s.body.P) === 'side');
  const exact = Number.isFinite(fps) ? `Expected error ±${height(errorAt(fps), settings.unit)} ${settings.unit} at ${Math.round(fps)} fps` : '';
  camera.dataset.state = run.poor ? 'poor' : !live && here === run.n ? 'ready' : '';
  if (live) {
    if (run.full) note('Storage is full, so this is not being saved', 'Export it when you finish');
    else if (run.poor) note(first.fix, first.text);
    else note(first?.text || (sideOn ? 'Facing the phone works best' : 'Counting jumps'), exact);
    return;
  }
  problem(run.poor ? first : null);
  $('#camera-go').textContent = run.poor ? 'Start anyway' : 'Start';
  if (tilt) { camera.style.setProperty('--lean', `${-tilt.elevation}deg`); camera.style.setProperty('--roll', `${-tilt.roll}deg`); }
  // Nobody there: how to place the phone. Somebody missing for a moment does not bring it back.
  if (run.engine.slots.some((s) => s.body)) run.seenAt = now;
  if (run.poor) run.poorAt = now;
  if (run.poor) guide(first.kind);
  else if (!(now - run.seenAt < 2500)) guide(turned() ? 'turn' : 'place');
  else if (!(now - run.poorAt < 800)) guide('');
  if (run.poor) note(''); // said across the top
  else if (here === run.n) note('Ready. Jump when you like');
  else if (first) note(first.text, exact);
  else if ($('#guide').dataset.kind === 'turn') note('Turn the phone sideways to fit everyone');
  else if (!(now - run.seenAt < 2500)) note(`Prop the phone low, 3 to 4 m away, leaning back a little`);
  else note(run.n > 1 ? `${here} of ${run.n} ready` : 'Almost ready', exact);
}

// ---- the phone's lean

let tilt = null, tiltOn = false;

// iPhones ask for permission, and only from a tap. Whatever the answer, listen: if it was
// no, nothing arrives and the lean is worked out from the athletes instead.
function watchTilt() {
  if (tiltOn || typeof DeviceOrientationEvent === 'undefined') return;
  tiltOn = true;
  const listen = () => window.addEventListener('deviceorientation', onTilt);
  try {
    if (typeof DeviceOrientationEvent.requestPermission === 'function') DeviceOrientationEvent.requestPermission().then(listen, listen);
    else listen();
  } catch { listen(); }
}
function onTilt(ev) {
  if (ev.beta == null || ev.gamma == null || !run) return;
  const now = { elevation: cameraElevation(ev.beta, ev.gamma, settings.facing), roll: horizonTilt(ev.beta, ev.gamma) };
  const k = tilt ? 0.1 : 1; // smoothed: the phone is propped, the sensor is noisy
  tilt = tilt ? { elevation: tilt.elevation + k * (now.elevation - tilt.elevation), roll: tilt.roll + k * (now.roll - tilt.roll) } : now;
}

// ---- controls

$('#camera-settings').innerHTML = ICONS.settings;
$('#camera-go').onclick = () => {
  if (camera.dataset.stage === 'live') askToFinish(!camera.classList.contains('asking'));
  else if (run?.engine) goLive();
};
$('#camera-end').onclick = () => { if (performance.now() - askedAt > 300) finish(); };

// Finishing takes two taps in two places: a ball or an elbow gives one. Jumps are counted
// all the while, and left alone the question goes away.
let askedAt = 0, asking;
function askToFinish(on) {
  clearTimeout(asking);
  camera.classList.toggle('asking', on);
  $('#camera-end').hidden = !on;
  if (camera.dataset.stage === 'live') $('#camera-go').textContent = on ? 'Keep going' : 'Finish';
  if (!on) return;
  askedAt = performance.now();
  play($('#camera-end'), { transform: ['scale(.7)', 'none'] }, { duration: 420, easing: POP });
  asking = setTimeout(() => askToFinish(false), 6000);
}
$('#camera-settings').onclick = () => openSettings({ hasWide: source.hasWide, onCamera: reopen });

function reopen() {
  if (!run) return;
  source.stop();
  tilt = null;
  connect();
}

export async function finish() {
  if (!run) return;
  const { session, engine, pending } = run;
  run.stopWaiting();
  engine?.flush().forEach((j) => session.add(record(j)));
  if (session.jumps.length) { persist(session); askToKeep(); }
  if (camera.dataset.stage === 'live') carry($$('.slab'));
  stopCamera();
  leave(session.jumps.length ? session : null);
  await Promise.allSettled(pending);
  picturesSaved();
  tidyClips();
}

function stopCamera() {
  source.close();
  run?.release?.();
  run = null;
  tilt = null;
  window.removeEventListener('deviceorientation', onTilt);
  tiltOn = false;
  $('#slabs').innerHTML = $('#camera-said').textContent = '';
  askToFinish(false);
  problem(null);
  camera.classList.remove('counting');
  closeStage();
  try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch { /* optional */ }
}

function goFullScreen() {
  if (!matchMedia('(pointer: coarse)').matches) return;
  try { document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {}); } catch { /* iPhones have no full screen in the browser */ }
}

// iPads say they are Macs, but only they can be touched.
const APPLE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const UNBLOCK = APPLE
  ? ['Open the <b>Settings</b> app, then <b>Apps</b>, <b>Safari</b>, <b>Camera</b>', 'Choose <b>Allow</b>', 'Come back here and start again']
  : ['Tap the icon to the left of the address', 'Open <b>Permissions</b> and allow the <b>Camera</b>', 'Start again'];

// What went wrong, and what to do: { title, text, steps }.
export function cameraMessage(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return { title: 'The camera is blocked', text: 'To allow it:', steps: UNBLOCK };
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return { title: 'No camera was found', text: 'You can still measure a video filmed on another phone.' };
  if (e?.name === 'NotReadableError') return { title: 'Another app is using the camera', text: 'Close it, then start again.' };
  return { title: 'The camera could not start', text: `${e?.message || ''} Check your connection, then start again.`.trim() };
}

// A phone call or a glance at another app stops the camera: pick up where it left off.
document.addEventListener('visibilitychange', async () => {
  if (!run || document.visibilityState !== 'visible') return;
  run.release?.();
  run.release = await keepAwake();
  primeSound();
  const track = source.stream?.getVideoTracks()[0];
  if (!track || track.readyState === 'ended') reopen(); else video.play().catch(() => {});
});
window.addEventListener('pagehide', () => run?.release?.());

// For the end-to-end tests: how the run is going.
export const inspect = () => run && { stage: camera.dataset.stage, startupMs: run.startupMs, fps: source.clock.fps, clock: source.clock.name, jitter: source.clock.jitter, tilt: run.engine?.tilt, jumps: run.session.jumps };
