// Tiny IndexedDB wrapper (no dependencies).
// Schema changes go into MIGRATIONS: each entry upgrades from version i to i+1 and must never delete user data.
const DB_NAME = 'listen-english';
const MIGRATIONS = [
  // v1: initial stores
  (db) => {
    db.createObjectStore('kv');                                          // misc values (last good catalog, …)
    db.createObjectStore('downloads', { keyPath: 'id' });                // offline lessons: data snapshot + audio url
    db.createObjectStore('favorites', { keyPath: 'id' });
    const h = db.createObjectStore('history', { keyPath: 'key', autoIncrement: true });
    h.createIndex('at', 'at');
    db.createObjectStore('stats_daily', { keyPath: 'date' });
    db.createObjectStore('vocab_saved', { keyPath: 'key' });
    db.createObjectStore('log', { keyPath: 'key', autoIncrement: true });
  },
];
export const DB_VERSION = MIGRATIONS.length;
export const BACKUP_STORES = ['favorites', 'history', 'stats_daily', 'vocab_saved'];

let dbp;
export function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      for (let v = e.oldVersion; v < DB_VERSION; v++) MIGRATIONS[v](req.result, req.transaction);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked by another tab'));
  });
  return dbp;
}

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

async function run(store, mode, fn) {
  const db = await openDB();
  const tx = db.transaction(store, mode);
  const result = await fn(tx.objectStore(store));
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
  return result;
}

export const db = {
  get: (s, k) => run(s, 'readonly', (os) => wrap(os.get(k))),
  all: (s) => run(s, 'readonly', (os) => wrap(os.getAll())),
  put: (s, v, k) => run(s, 'readwrite', (os) => wrap(k === undefined ? os.put(v) : os.put(v, k))),
  del: (s, k) => run(s, 'readwrite', (os) => wrap(os.delete(k))),
  clear: (s) => run(s, 'readwrite', (os) => wrap(os.clear())),
  count: (s) => run(s, 'readonly', (os) => wrap(os.count())),
  /** Put many values in one transaction. */
  putMany: (s, values) => run(s, 'readwrite', (os) => Promise.all(values.map((v) => wrap(os.put(v))))),
  /** Delete the oldest entries so the store keeps at most `max` (autoIncrement stores). */
  trim: (s, max) => run(s, 'readwrite', async (os) => {
    const n = await wrap(os.count());
    if (n <= max) return 0;
    let toDelete = n - max;
    await new Promise((res, rej) => {
      const c = os.openCursor();
      c.onsuccess = () => { const cur = c.result; if (cur && toDelete-- > 0) { cur.delete(); cur.continue(); } else res(); };
      c.onerror = () => rej(c.error);
    });
    return n - max;
  }),
};
