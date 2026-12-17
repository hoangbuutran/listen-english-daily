// Offline lessons.
// A downloaded lesson = IndexedDB record {id, hash, audio, size, data, at} + the mp3 in Cache Storage.
// The record keeps the transcript/timings that match *that* audio file, so an old download stays
// playable and correct even after a new build changes the lesson. Updates replace a download only
// after the new audio has been stored (never leave the user without a playable copy).
import { db } from './db.js';
import { content, getPack, lessonMeta } from './content.js';
import { log } from './log.js';
import { absUrl, emitter } from './util.js';
import { cacheVocab } from './vocab-audio.js';

export const AUDIO_CACHE = 'audio-v1';      // name kept from v2 so existing downloads survive
const LEGACY_RE = /\/audio\/([a-z0-9-]+)\.mp3\?v=([0-9a-f]{8})$/;

export const offline = {
  records: new Map(),
  events: emitter(),
  downloading: null,          // AbortController while a download runs
  inUse: () => null,          // absolute URL the player is using (set by player.js)
  beforeReplace: async () => {},   // called before a downloaded file is replaced (set by player.js)
};
const cacheOpen = () => caches.open(AUDIO_CACHE);

async function cacheHas(url) {
  const c = await cacheOpen();
  return !!(await c.match(absUrl(url)));
}

// catalog fields kept with a download, so it still shows correctly if the lesson leaves the catalog
const snap = (m) => ({ id: m.id, title: m.title, titleVi: m.titleVi, area: m.area, group: m.group, level: m.level, duration: m.duration });
async function putRecord(rec) { offline.records.set(rec.id, rec); await db.put('downloads', rec); }
async function dropRecord(id) { offline.records.delete(id); await db.del('downloads', id); }

/** Start-up: load records, migrate v2 caches, repair inconsistencies. Returns a summary for the log. */
export async function initOffline() {
  if (!('caches' in window)) return { migrated: 0 };
  for (const r of await db.all('downloads')) offline.records.set(r.id, r);
  const migrated = await migrateLegacyCache();
  const repaired = await reconcile();
  return { migrated, repaired };
}

/** v2 stored audio as audio/<id>.mp3?v=<sha8>. v3 names the same bytes audio/<id>.<sha8>.mp3. */
async function migrateLegacyCache() {
  const cache = await cacheOpen();
  let n = 0;
  for (const req of await cache.keys()) {
    const m = LEGACY_RE.exec(req.url);
    if (!m) continue;
    const [, id, h] = m;
    const meta = lessonMeta(id);
    if (!meta || meta.audio !== `audio/${id}.${h}.mp3`) {
      log('migrate: giữ nguyên audio cũ (nội dung đã đổi)', id);
      continue;                                           // keep it; never delete what we cannot replace
    }
    try {
      const pack = await getPack(meta.pack);
      const resp = await cache.match(req);
      await cache.put(absUrl(meta.audio), resp);
      await putRecord({ id, hash: meta.hash, audio: meta.audio, size: meta.size, data: pack.lessons[id], meta: snap(meta), at: Date.now(), from: 'v2' });
      await cache.delete(req);
      n++;
    } catch (e) {
      log('migrate: hoãn (chưa tải được dữ liệu)', `${id} ${e.message}`);   // retried next start
    }
  }
  if (n) log('migrate: chuyển audio offline v2 → v3', `${n} bài`);
  return n;
}

async function reconcile() {
  const cache = await cacheOpen();
  const keys = new Set((await cache.keys()).map((r) => r.url));
  let repaired = 0;
  // records whose audio the browser evicted are no longer offline
  for (const rec of [...offline.records.values()]) {
    if (!keys.has(absUrl(rec.audio))) { await dropRecord(rec.id); repaired++; }
  }
  // audio cached by the service worker while listening, without a record yet → adopt it
  const referenced = new Set([...offline.records.values()].map((r) => absUrl(r.audio)));
  for (const url of keys) {
    if (referenced.has(url) || LEGACY_RE.test(url)) continue;
    const meta = content.catalog.lessons.find((l) => absUrl(l.audio) === url);
    if (meta) {
      try { await adopt(meta); repaired++; } catch {}
    } else {
      // a superseded file of a lesson that already has a newer record → unusable, safe to drop
      const id = (url.match(/\/audio\/([a-z0-9-]+)\.[0-9a-f]{8}\.mp3$/) || [])[1];
      if (id && offline.records.has(id) && url !== offline.inUse()) { await cache.delete(url); repaired++; }
    }
  }
  return repaired;
}

/** Remove cached mp3 files that belong to a lesson whose download now points to a newer file. */
async function dropSuperseded() {
  const cache = await cacheOpen();
  for (const req of await cache.keys()) {
    const id = (req.url.match(/\/audio\/([a-z0-9-]+)\.[0-9a-f]{8}\.mp3$/) || [])[1];
    const rec = id && offline.records.get(id);
    if (rec && absUrl(rec.audio) !== req.url && req.url !== offline.inUse()) await cache.delete(req);
  }
}

async function adopt(meta, data) {
  if (offline.records.has(meta.id) && offline.records.get(meta.id).hash === meta.hash) return;
  if (!data) data = (await getPack(meta.pack)).lessons[meta.id];
  await putRecord({ id: meta.id, hash: meta.hash, audio: meta.audio, size: meta.size, data, meta: snap(meta), at: Date.now(), from: 'played' });
  offline.events.emit('change');
}

/** Called when the service worker reports it cached an mp3 that was being played. */
export async function onAudioCached(url, currentData) {
  const meta = content.catalog.lessons.find((l) => absUrl(l.audio) === url);
  if (!meta) return;
  const data = currentData && currentData.id === meta.id && currentData.hash === meta.hash ? currentData : undefined;
  await adopt(meta, data).catch(() => {});
}

/**
 * What to play for a lesson: the downloaded copy (audio + matching transcript) when there is one,
 * otherwise the current version from the network/cache.
 */
export async function resolveLesson(id) {
  const meta = lessonMeta(id);
  const rec = offline.records.get(id);
  // A downloaded copy always wins: its transcript matches its audio, and it works without network.
  // If a newer version exists, download()/autoUpdate() replaces the copy once the new audio is stored.
  if (rec) {
    return { meta: meta || rec.meta || { id, title: id, titleVi: '', duration: 0 }, data: rec.data, audio: rec.audio,
      offline: true, stale: !!meta && rec.hash !== meta.hash };
  }
  if (!meta) throw new Error('Bài không còn trong danh mục: ' + id);
  const pack = await getPack(meta.pack);
  return { meta, data: pack.lessons[id], audio: meta.audio, offline: false, stale: false };
}

export const isOffline = (id) => offline.records.has(id);
export const hasUpdate = (id) => { const r = offline.records.get(id), m = lessonMeta(id); return !!(r && m && r.hash !== m.hash); };
export const pendingUpdates = () => [...offline.records.values()].filter((r) => hasUpdate(r.id)).map((r) => lessonMeta(r.id));
export const downloadedBytes = (ids) => [...offline.records.values()].filter((r) => !ids || ids.has(r.id)).reduce((a, r) => a + (r.size || 0), 0);

export async function storageInfo() {
  const out = { usage: 0, quota: 0, persisted: false };
  try {
    const est = await navigator.storage.estimate();
    out.usage = est.usage || 0; out.quota = est.quota || 0;
    out.persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
  } catch {}
  return out;
}

/**
 * Download (or update) lessons. Each lesson is stored atomically: new audio first, then the record,
 * then the old audio file is removed.
 * @returns {{done:number, failed:number, cancelled:boolean, bytes:number}}
 */
export async function download(metas, { onProgress } = {}) {
  if (offline.downloading) throw new Error('Đang tải, hãy đợi hoặc hủy');
  const todo = metas.filter((m) => m && (!offline.records.has(m.id) || hasUpdate(m.id)));
  const bytes = todo.reduce((a, m) => a + (m.size || 0), 0);
  const st = await storageInfo();
  if (st.quota && st.quota - st.usage < bytes * 1.2 + 5e6) {
    throw new Error(`Không đủ bộ nhớ: cần ~${(bytes / 1048576).toFixed(0)} MB, còn ~${((st.quota - st.usage) / 1048576).toFixed(0)} MB`);
  }
  const ctrl = new AbortController();
  offline.downloading = ctrl;
  const cache = await cacheOpen();
  let done = 0, failed = 0, stored = 0;
  const queue = todo.slice();
  const worker = async () => {
    while (queue.length && !ctrl.signal.aborted) {
      const m = queue.shift();
      try {
        const pack = await getPack(m.pack);
        // '?dl=1': the service worker lets this request go straight to the network (abortable, no double caching)
        const res = await fetch(m.audio + '?dl=1', { cache: 'no-store', signal: ctrl.signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blob = await res.blob();
        await cache.put(absUrl(m.audio), new Response(blob, { headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': String(blob.size) } }));
        const old = offline.records.get(m.id);
        if (ctrl.signal.aborted) break;
        await putRecord({ id: m.id, hash: m.hash, audio: m.audio, size: blob.size, data: pack.lessons[m.id], meta: snap(m), at: Date.now(), from: 'download' });
        stored++;
        await cacheVocab(pack.lessons[m.id]?.vocab, ctrl.signal);   // small pronunciation clips, for offline use
        if (old && old.audio !== m.audio) {
          await offline.beforeReplace(m.id).catch(() => {});   // player moves off the old file first
          if (absUrl(old.audio) !== offline.inUse()) await cache.delete(absUrl(old.audio));
        }
      } catch (e) {
        if (!ctrl.signal.aborted) { failed++; log('lỗi tải', `${m.id} ${e.message}`); }
      }
      done++;
      onProgress && onProgress(done, todo.length);
    }
  };
  log('bắt đầu tải', `${todo.length} bài, ${(bytes / 1048576).toFixed(1)} MB`);
  await Promise.all([worker(), worker(), worker()]);
  const cancelled = ctrl.signal.aborted;
  offline.downloading = null;
  await dropSuperseded().catch(() => {});
  if (navigator.storage && navigator.storage.persist) await navigator.storage.persist().catch(() => {});
  log(cancelled ? 'đã hủy tải' : 'tải xong', `${stored}/${todo.length}${failed ? `, lỗi ${failed}` : ''}`);
  offline.events.emit('change');
  return { done: stored, failed, cancelled, bytes, total: todo.length };
}

export function cancelDownload() { if (offline.downloading) offline.downloading.abort(); }

export async function remove(ids) {
  const cache = await cacheOpen();
  for (const id of ids) {
    const rec = offline.records.get(id);
    if (rec) await cache.delete(absUrl(rec.audio));
    const meta = lessonMeta(id);
    if (meta) await cache.delete(absUrl(meta.audio));
    await dropRecord(id);
  }
  log('xóa audio', `${ids.length} bài`);
  offline.events.emit('change');
}

/** Bring downloaded lessons up to date when online. Old copies stay until the new one is stored. */
export async function autoUpdate() {
  const list = pendingUpdates();
  if (!list.length || !navigator.onLine || offline.downloading) return null;
  log('cập nhật bài đã tải', `${list.length} bài`);
  return download(list);
}
