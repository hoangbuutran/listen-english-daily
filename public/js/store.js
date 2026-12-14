// Settings and resume position: localStorage (synchronous, so it is safe to write in 'pagehide').
// Larger learning data lives in IndexedDB (db.js).
const P = 'led.';
export const SETTINGS_SCHEMA = 3;

export const store = {
  get(k, d) { try { const v = localStorage.getItem(P + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(P + k); } catch {} },
  /** All app keys (for backup). */
  dump() {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith(P)) out[k.slice(P.length)] = localStorage.getItem(k);
    }
    return out;
  },
};

/**
 * Migrate settings written by older app versions. Never drops data: old values are kept
 * under 'migrated.*' until a later version removes them on purpose.
 * @param {(legacyLv:number, legacyLs:number) => string|null} legacyIdFor maps a v2 position to a lesson id
 */
export function migrateSettings(legacyIdFor) {
  const ver = store.get('schema', 2);
  if (ver >= SETTINGS_SCHEMA) return [];
  const done = [];
  // v2 stored the resume position as array indices {lv, ls, line, t}
  const pos = store.get('pos', null);
  if (pos && pos.id == null && Number.isInteger(pos.lv) && Number.isInteger(pos.ls)) {
    const id = legacyIdFor(pos.lv, pos.ls);
    store.set('migrated.pos.v2', pos);
    if (id) { store.set('pos', { id, line: pos.line || 0, t: pos.t || 0 }); done.push(`vị trí nghe → ${id}`); }
    else store.del('pos');
  }
  // v2 kept the playback log in localStorage; v3 keeps it in IndexedDB (moved by log.js)
  store.set('schema', SETTINGS_SCHEMA);
  return done;
}
