// One short sound per counted jump. Each athlete has their own note, so a coach can hear
// who was counted without looking. A doubtful jump ends on a lower note; a new best climbs.

const NOTES = [659.25, 880, 1174.66]; // E5, A5, D6: athletes 1, 2, 3
let ctx = null;

// Browsers only let sound start from a tap: call this from one.
export function primeSound() {
  try {
    // Counts as media, so an iPhone's silent switch does not mute it.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume();
  } catch { /* no sound on this device */ }
}

function note(freq, at, length = 0.16, level = 0.5) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  o.connect(g).connect(ctx.destination);
  o.start(at);
  o.stop(at + length + 0.02);
}

export function playJump(athlete, { doubtful = false, best = false } = {}) {
  try {
    if (!ctx) return;
    if (ctx.state !== 'running') ctx.resume(); // iPhones pause sound after a call or Siri
    const f = NOTES[athlete % NOTES.length], t = ctx.currentTime;
    note(f, t);
    if (doubtful) { note(f / 2, t + 0.15, 0.22); return; }
    note(f * 1.5, t + 0.09, 0.2, 0.35);
    if (best) note(f * 2, t + 0.18, 0.32, 0.35);
  } catch { /* sound is optional */ }
}

export function playReady() {
  try { [523.25, 659.25, 783.99].forEach((f, i) => note(f, ctx.currentTime + i * 0.1, 0.18, 0.4)); } catch { /* optional */ }
}
