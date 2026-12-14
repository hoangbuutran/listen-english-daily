// Backup / restore of learning data as a JSON file (no server, no account).
// Audio is not included (it can be downloaded again); the list of downloaded lessons is.
import { store } from './store.js';
import { db, BACKUP_STORES } from './db.js';
import { offline } from './offline.js';
import { today } from './util.js';

const FORMAT = 'listen-english-backup';
const FORMAT_VERSION = 1;
const SKIP_KEYS = /^(log|migrated\.|restore\.)/;

export async function exportBackup() {
  const settings = {};
  for (const [k, v] of Object.entries(store.dump())) if (!SKIP_KEYS.test(k)) settings[k] = v;
  const stores = {};
  for (const s of BACKUP_STORES) stores[s] = await db.all(s);
  const data = {
    format: FORMAT, formatVersion: FORMAT_VERSION, app: self.BUILD?.version || '', exportedAt: new Date().toISOString(),
    settings, stores, downloads: [...offline.records.keys()],
  };
  return { blob: new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), name: `listen-english-backup-${today()}.json` };
}

/** Validate, ask for confirmation, then restore. Collections are merged (never deleted). */
export async function importBackup(text, confirmFn) {
  const data = JSON.parse(text);
  if (data.format !== FORMAT) throw new Error('không phải file sao lưu của app');
  if (!(data.formatVersion >= 1 && data.formatVersion <= FORMAT_VERSION)) throw new Error('phiên bản sao lưu không hỗ trợ: ' + data.formatVersion);
  if (typeof data.settings !== 'object' || typeof data.stores !== 'object') throw new Error('thiếu dữ liệu');
  const counts = BACKUP_STORES.map((s) => `${s}: ${(data.stores[s] || []).length}`).join(', ');
  const ok = confirmFn({ date: (data.exportedAt || '').slice(0, 10), text: `${Object.keys(data.settings).length} cài đặt · ${counts} · ${(data.downloads || []).length} bài đã tải` });
  if (!ok) return null;
  for (const [k, raw] of Object.entries(data.settings)) {
    if (SKIP_KEYS.test(k) || typeof raw !== 'string') continue;
    try { JSON.parse(raw); localStorage.setItem('led.' + k, raw); } catch {}
  }
  for (const s of BACKUP_STORES) {
    const rows = Array.isArray(data.stores[s]) ? data.stores[s] : [];
    if (rows.length) await db.putMany(s, rows);
  }
  if (Array.isArray(data.downloads)) store.set('restore.pendingDownloads', data.downloads);
  return true;
}
