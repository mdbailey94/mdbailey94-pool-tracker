// Sessions and settings, on this device only.
//
// Session record: { id, startedAt, athletes, names: [per athlete], fps, jumps: [{ id, at,
// athlete (from 0), heightM, lowM, highM, flightTime, flightHeightM, headRiseM, pushOffM,
// offsetM, confidence, flags: [codes], checked }] }. What is shown is heightM + offsetM.
// Sessions saved by earlier versions have no names, ids, flags or checked, and the oldest
// no athlete; they are read as they are.

import { shownHeight, summary } from './session.js';

const KEYS = {
  sessions: 'jump-height-sessions', unit: 'jump-height-unit', athletes: 'jump-height-athletes',
  facing: 'jump-height-camera', wide: 'jump-height-wide', offset: 'jump-height-reach-offset', replays: 'jump-height-replays',
};

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

// ---- settings

export const loadSettings = () => {
  const n = Number(read(KEYS.athletes, 3)), offset = Number(read(KEYS.offset, 0));
  return {
    unit: read(KEYS.unit, 'cm') === 'in' ? 'in' : 'cm',
    athletes: n >= 1 && n <= 3 ? Math.round(n) : 3,
    facing: read(KEYS.facing, 'user') === 'environment' ? 'environment' : 'user', // front: athletes see their numbers
    wide: read(KEYS.wide, true) !== false,
    offset: Number.isFinite(offset) && Math.abs(offset) <= 0.3 ? offset : 0, // jump-and-reach adjustment, m
    replays: read(KEYS.replays, true) !== false,
  };
};
export const saveSetting = (key, value) => write(KEYS[key], value);

// ---- sessions

// The storage is shared by every page on this address, so anything malformed is dropped.
const validJump = (j) => j && Number.isFinite(j.heightM) && Number.isFinite(j.flightTime);

export function loadSessions() {
  const all = read(KEYS.sessions, []);
  if (!Array.isArray(all)) return [];
  return all
    .filter((s) => s && typeof s.id === 'string' && !Number.isNaN(Date.parse(s.startedAt)) && Array.isArray(s.jumps))
    .map((s) => ({
      ...s,
      names: Array.isArray(s.names) ? s.names.map((n) => (typeof n === 'string' ? n : '')) : [],
      jumps: s.jumps.filter(validJump).map((j, i) => ({
        ...j, id: typeof j.id === 'string' ? j.id : `${s.id}-${i}`, athlete: j.athlete >= 0 && j.athlete < 3 ? Math.trunc(j.athlete) : 0,
        flags: Array.isArray(j.flags) ? j.flags.filter((f) => typeof f === 'string') : [], confidence: ['high', 'medium', 'low'].includes(j.confidence) ? j.confidence : 'medium',
      })),
    }))
    .filter((s) => s.jumps.length)
    .map((s) => ({ ...s, athletes: Math.max(1, Math.min(3, Math.trunc(s.athletes) || 1), ...s.jumps.map((j) => j.athlete + 1)) }));
}

// Saves or replaces a session; one without jumps is removed. False when the phone is full.
export function saveSession(record) {
  const all = loadSessions().filter((s) => s.id !== record.id);
  if (record.jumps.length) all.push(record);
  all.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  return write(KEYS.sessions, all);
}

export const deleteSession = (id) => write(KEYS.sessions, loadSessions().filter((s) => s.id !== id));

// ---- history

const same = (name) => name.trim().toLocaleLowerCase();

// Everyone who has been named, with their numbers per session, oldest first.
export function athleteHistory(sessions) {
  const people = new Map();
  for (const s of [...sessions].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))) {
    const byName = new Map(); // two lanes given the same name are the same person
    (s.names || []).forEach((name, i) => {
      if (!name?.trim()) return;
      const jumps = s.jumps.filter((j) => j.athlete === i);
      if (jumps.length) byName.set(same(name), { name: name.trim(), jumps: [...(byName.get(same(name))?.jumps || []), ...jumps] });
    });
    for (const [key, { name, jumps }] of byName) {
      const p = people.get(key) || { key, sessions: [], jumps: [] };
      const { n, best, average } = summary(jumps);
      p.name = name; // as last written
      p.sessions.push({ id: s.id, at: s.startedAt, n, best: shownHeight(best), average });
      p.jumps.push(...jumps);
      people.set(key, p);
    }
  }
  return [...people.values()].map(({ jumps, ...p }) => {
    const { n, best, average } = summary(jumps);
    return { ...p, n, best: shownHeight(best), average };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export const knownNames = (sessions) => athleteHistory(sessions).map((p) => p.name);

// ---- CSV

// A leading = + - @ would run as a formula when the file is opened in a spreadsheet.
const cell = (v) => {
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const COLUMNS = ['session_started', 'jump', 'athlete', 'name', 'time', 'height_cm', 'height_in', 'low_cm', 'high_cm',
  'adjustment_cm', 'flight_time_only_cm', 'push_off_cm', 'head_rise_cm', 'flight_time_ms', 'confidence', 'flags', 'checked'];

// Heights are as shown in the app: they include any jump-and-reach adjustment.
export function toCSV(sessions) {
  const cm = (m) => (Number.isFinite(m) ? (m * 100).toFixed(1) : '');
  const rows = sessions.flatMap((s) => s.jumps.map((j, i) => {
    const a = Number.isFinite(j.offsetM) ? j.offsetM : 0, h = shownHeight(j);
    return [s.startedAt, i + 1, j.athlete + 1, s.names?.[j.athlete] || '', Number.isFinite(j.at) ? new Date(j.at).toISOString() : '',
      cm(h), (h * 39.3701).toFixed(1), cm(j.lowM + a), cm(j.highM + a), cm(a), cm(j.flightHeightM), cm(j.pushOffM), cm(j.headRiseM),
      Math.round(j.flightTime * 1000), j.confidence, (j.flags || []).join(' '), j.checked ? 'yes' : ''];
  }));
  return `${[COLUMNS, ...rows].map((r) => r.map(cell).join(',')).join('\n')}\n`;
}

// Hands a file to the user: the share sheet on phones, a download elsewhere.
export async function shareFile(name, text, type = 'text/csv') {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
