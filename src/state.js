// What the screens share: settings, and the session being worked on.

import { Session } from './session.js';
import { deleteSession, loadSessions, loadSettings, saveSession, saveSetting } from './store.js';
import { deleteClips, pruneClips } from './clips.js';

export const settings = loadSettings();
export function set(key, value) { settings[key] = value; saveSetting(key, value); }

let current = null;

// The session with this id, kept in memory so its changes can be undone.
export function openSession(id) {
  if (current?.id === id) return current;
  const rec = loadSessions().find((s) => s.id === id);
  current = rec ? new Session(rec) : null;
  return current;
}

export function newSession(athletes) { current = new Session({ athletes }); return current; }
// False when the phone is full. The session remembers it, as an older copy may be stored.
export function persist(session = current) {
  const saved = saveSession(session.toRecord());
  session.unsaved = !saved;
  return saved;
}
export function dropSession(id) {
  if (current?.id === id) current = null; // or it could be reopened, and saved again
  deleteSession(id);
  deleteClips(id);
}
export const tidyClips = () => pruneClips(loadSessions().map((s) => s.id));

// The browser is asked not to clear this site's storage when space runs low.
export const askToKeep = () => { navigator.storage?.persist?.().catch(() => {}); };
