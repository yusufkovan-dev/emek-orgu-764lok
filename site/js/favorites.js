// Favourites store: IndexedDB (db "emek-orgu" v1, store "favorites", key "id") with an
// in-memory Map fallback that has the same API. No DOM access, imports cleanly in Node.
const DB_NAME = "emek-orgu";
const STORE = "favorites";

const clone = (v) => (typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

/** The public API over a backend {put, del, get, all}. */
function makeApi(backend, now) {
  const list = async () =>
    (await backend.all()).sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0));
  return {
    async add(record) {
      await backend.put({ ...clone(record), savedAt: now().toISOString() });
    },
    async remove(id) {
      await backend.del(id);
    },
    async has(id) {
      return (await backend.get(id)) !== undefined;
    },
    list,
    async exportJson() {
      return JSON.stringify(await list(), null, 1);
    },
  };
}

function memoryBackend() {
  const map = new Map();
  return {
    async put(rec) {
      map.set(rec.id, rec);
    },
    async del(id) {
      map.delete(id);
    },
    async get(id) {
      const r = map.get(id);
      return r === undefined ? undefined : clone(r);
    },
    async all() {
      return [...map.values()].map(clone);
    },
  };
}

function openDb(indexedDB) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("indexedDB open failed"));
    req.onblocked = () => reject(new Error("indexedDB blocked"));
  });
}

function idbBackend(db) {
  // runs one request in its own transaction and resolves with the request result once committed
  const run = (mode, fn) =>
    new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(STORE, mode);
      } catch (e) {
        reject(e);
        return;
      }
      let result;
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => (result = req.result);
      tx.oncomplete = () => resolve(result);
      tx.onerror = tx.onabort = () => reject(tx.error || req.error || new Error("indexedDB failed"));
    });
  return {
    put: (rec) => run("readwrite", (s) => s.put(rec)),
    del: (id) => run("readwrite", (s) => s.delete(id)),
    get: (id) => run("readonly", (s) => s.get(id)),
    all: async () => (await run("readonly", (s) => s.getAll())) || [],
  };
}

/**
 * openFavorites() -> Promise<{add(record), remove(id), has(id), list(), exportJson()}>
 * Stored value: the full record plus savedAt (ISO). list() is newest saved first.
 * Without IndexedDB (or when it cannot be opened) the same API runs on a Map for this visit.
 */
export async function openFavorites({ indexedDB = globalThis.indexedDB, now = () => new Date() } = {}) {
  if (!indexedDB) return makeApi(memoryBackend(), now);
  try {
    return makeApi(idbBackend(await openDb(indexedDB)), now);
  } catch {
    return makeApi(memoryBackend(), now);
  }
}
