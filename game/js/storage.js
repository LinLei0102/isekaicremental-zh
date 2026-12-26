'use strict';

/* Where saves are kept: the browser's IndexedDB, with localStorage as a fallback.

   Why: localStorage only holds about 5 MB per site, and on itch.io every browser game shares that
   space, so other games' saves can fill it up and ours then can't save. IndexedDB holds hundreds
   of MB (it's shared too, but practically never fills up).

   IndexedDB can only be read in the background, so at startup every save of ours is read into
   memory (SaveStore.ready) before the game starts (js/main.js). After that:
   - SaveStore.get(key) / keys() read from memory, instantly.
   - SaveStore.set(key, text) writes to IndexedDB in the background (resolves true if it worked).
     If IndexedDB isn't available (Firefox with the game opened as a file, blocked storage...),
     it writes to localStorage instead, as before.

   Saves already in localStorage (older versions of the game) move to IndexedDB on the first load,
   and are only removed from localStorage once IndexedDB has them. Closing the page also writes a
   quick copy to localStorage (IndexedDB may not finish in time); the next load keeps whichever
   copy is newer (savedAt). */

// The browser stores the save under this name. Never change it after release: players' saves
// would seem to disappear. It must be unique: itch.io and other sites host many games on one
// address, and those games all share one storage space.
const SAVE_KEY = 'isekaicremental-save';

// Earlier save names (before the game had its name). A save found under one moves to SAVE_KEY,
// but only if it really is this game's save. Backups move too.
const OLD_SAVE_KEYS = ['untitled-loop-save'];

const SaveStore = (() => {
  const DB_NAME = 'isekaicremental';   // the IndexedDB database (unique per game, like SAVE_KEY)
  const TABLE = 'saves';               // key -> save text
  const cache = new Map();
  let db = null;                       // null: no IndexedDB, localStorage is used

  const isOurKey = k => k === SAVE_KEY || k.startsWith(SAVE_KEY + '-backup-');
  const savedAt = raw => { try { return JSON.parse(raw).savedAt || 0; } catch (e) { return 0; } };
  const isOurs = raw => { try { const d = JSON.parse(raw); return !!d && Array.isArray(d.skills) && typeof d.runNumber === 'number'; } catch (e) { return false; } };
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
  const lsRemove = k => { try { localStorage.removeItem(k); } catch (e) { /* no storage */ } };
  const lsKeys = () => { try { return Object.keys(localStorage); } catch (e) { return []; } };

  function openDb() {
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), 3000);   // never hang the game's start
      const done = v => { clearTimeout(timer); resolve(v); };
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(TABLE);
        req.onsuccess = () => done(req.result);
        req.onerror = () => done(null);
        req.onblocked = () => done(null);
      } catch (e) { done(null); }
    });
  }

  // One request in its own transaction; resolves with the result once it's really stored.
  function request(mode, fn) {
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(TABLE, mode);
        const req = fn(tx.objectStore(TABLE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      } catch (e) { reject(e); }
    });
  }

  async function readAll() {
    const keys = await request('readonly', s => s.getAllKeys());
    const vals = await request('readonly', s => s.getAll());
    keys.forEach((k, i) => cache.set(k, vals[i]));
  }

  // Older save names in localStorage → SAVE_KEY (still in localStorage; moved to IndexedDB below).
  function renameOldSaves() {
    for (const old of OLD_SAVE_KEYS) {
      for (const k of lsKeys()) {
        if (k !== old && !k.startsWith(old + '-backup-')) continue;
        const raw = lsGet(k);
        if (!isOurs(raw)) continue;
        // The main save goes to SAVE_KEY, unless there already is one: then it's kept as a backup.
        let to = SAVE_KEY + k.slice(old.length);
        if (lsGet(to) != null || cache.has(to)) to = SAVE_KEY + '-backup-' + Date.now();
        if (lsSet(to, raw)) lsRemove(k);
      }
    }
  }

  // Our saves in localStorage → IndexedDB. The newer copy of the main save wins.
  async function moveToDb() {
    for (const k of lsKeys().filter(isOurKey)) {
      const raw = lsGet(k);
      if (raw == null) continue;
      const have = cache.get(k);
      if (have != null && (k !== SAVE_KEY || savedAt(have) >= savedAt(raw))) { lsRemove(k); continue; }   // IndexedDB's is as new
      try {
        await request('readwrite', s => s.put(raw, k));
        cache.set(k, raw);
        lsRemove(k);   // only once IndexedDB has it
      } catch (e) { /* keep it in localStorage */ }
    }
  }

  const ready = (async () => {
    try {
      db = typeof indexedDB !== 'undefined' ? await openDb() : null;
      if (db) await readAll();
    } catch (e) { db = null; cache.clear(); }
    renameOldSaves();
    if (db) await moveToDb();
    else for (const k of lsKeys().filter(isOurKey)) cache.set(k, lsGet(k));   // no IndexedDB: localStorage as before
  })();

  return {
    ready,
    usingDb: () => !!db,
    get: k => (cache.has(k) ? cache.get(k) : null),
    keys: () => [...cache.keys()],
    // Resolves true if it was stored. slim(): a smaller version to try if localStorage is full.
    async set(k, v, slim) {
      cache.set(k, v);
      if (db) {
        try { await request('readwrite', s => s.put(v, k)); lsRemove(k); return true; } catch (e) { /* fall back below */ }
      }
      return lsSet(k, v) || (!!slim && lsSet(k, slim()));
    },
    async remove(k) {
      cache.delete(k);
      lsRemove(k);
      if (db) { try { await request('readwrite', s => s.delete(k)); } catch (e) { /* gone from memory anyway */ } }
    },
    // Closing the page: IndexedDB may not finish in time, so also a quick localStorage copy
    // (moved back into IndexedDB on the next load if it's the newer one).
    setNow(k, v) { cache.set(k, v); return lsSet(k, v); },
    // Everything of ours, gone (tests and hard resets).
    async wipe() {
      await ready;
      for (const k of [...cache.keys()]) await this.remove(k);
      for (const k of lsKeys().filter(isOurKey)) lsRemove(k);
    },
  };
})();
