// Saved replays, in this browser's own database. Only the latest sessions keep theirs.

const KEEP_SESSIONS = 10;
let opening = null;

const done = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });

function open() {
  opening ||= new Promise((ok, no) => {
    const req = indexedDB.open('jump-height-clips', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('clips', { keyPath: 'id' }).createIndex('session', 'session');
    req.onsuccess = () => ok(req.result);
    req.onerror = () => { opening = null; no(req.error); };
  });
  return opening;
}

async function store(mode) { return (await open()).transaction('clips', mode).objectStore('clips'); }

// Replays are an extra: a full or blocked database must never get in the way of a jump.
const quietly = (fn, fallback) => async (...args) => { try { return await fn(...args); } catch (e) { console.warn('Replay storage:', e?.message ?? e); return fallback; } };

export const saveClip = quietly(async (id, session, clip) => { await done((await store('readwrite')).put({ id, session, ...clip })); return true; }, false);
export const loadClip = quietly(async (id) => (await done((await store('readonly')).get(id))) || null, null);

export const deleteClips = quietly(async (session) => {
  const s = await store('readwrite');
  for (const key of await done(s.index('session').getAllKeys(session))) s.delete(key);
});
export const deleteAllClips = quietly(async () => { await done((await store('readwrite')).clear()); });

// sessionIds: newest first.
export const pruneClips = quietly(async (sessionIds) => {
  const keep = new Set(sessionIds.slice(0, KEEP_SESSIONS)), s = await store('readwrite');
  await new Promise((ok) => {
    s.index('session').openKeyCursor().onsuccess = (ev) => {
      const c = ev.target.result;
      if (!c) { ok(); return; }
      if (!keep.has(c.key)) s.delete(c.primaryKey);
      c.continue();
    };
  });
});
