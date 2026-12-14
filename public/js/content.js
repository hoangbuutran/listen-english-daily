// Content catalog + lazily loaded packs.
// Rollback safety: the last catalog that passed validation is kept in IndexedDB and used
// when a new catalog cannot be fetched or is broken.
import { db } from './db.js';
import { log } from './log.js';

export const content = {
  catalog: null,
  byId: new Map(),
  source: '',            // 'network' | 'last-good'
  packs: new Map(),      // packId -> Promise<pack json>
};

export function validateCatalog(c) {
  if (!c || c.schema !== 3 || !Array.isArray(c.lessons) || !c.lessons.length || !Array.isArray(c.areas) || !c.packs) return 'cấu trúc sai';
  const ids = new Set();
  for (const l of c.lessons) {
    if (!l.id || !l.audio || !l.pack || !l.hash || !(l.duration > 0)) return `bài thiếu trường: ${l.id}`;
    if (ids.has(l.id)) return `trùng id: ${l.id}`;
    if (!c.packs[l.pack]) return `thiếu pack: ${l.pack}`;
    ids.add(l.id);
  }
  return null;
}

function setCatalog(c, source) {
  content.catalog = c;
  content.source = source;
  content.byId = new Map(c.lessons.map((l, i) => [l.id, { ...l, index: i }]));
  content.packs.clear();
}

export async function loadCatalog() {
  let problem;
  try {
    const res = await fetch('data/catalog.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const c = await res.json();
    problem = validateCatalog(c);
    if (!problem) {
      setCatalog(c, 'network');
      db.put('kv', c, 'catalog.lastGood').catch(() => {});
      return content.catalog;
    }
  } catch (e) { problem = e.message; }
  const last = await db.get('kv', 'catalog.lastGood').catch(() => null);
  if (last && !validateCatalog(last)) {
    setCatalog(last, 'last-good');
    log('dùng catalog dự phòng', `${last.version} (lỗi: ${problem})`);
    return content.catalog;
  }
  throw new Error('Không tải được danh mục bài: ' + problem);
}

/** Fetch a pack (transcripts). If the pack URL vanished (new deploy), reload the catalog once and retry. */
export function getPack(packId) {
  if (!content.packs.has(packId)) {
    const p = (async () => {
      const meta = content.catalog.packs[packId];
      let res = await fetch(meta.url).catch(() => null);
      if (!res || !res.ok) {
        if (res && res.status === 404 && content.source === 'network') {
          await loadCatalog();
          res = await fetch(content.catalog.packs[packId].url);
        }
        if (!res || !res.ok) throw new Error('Không tải được nội dung bài (mất mạng?)');
      }
      return res.json();
    })();
    p.catch(() => content.packs.delete(packId));
    content.packs.set(packId, p);
  }
  return content.packs.get(packId);
}

export const lessonMeta = (id) => content.byId.get(id);
export const lessonsOf = (pred) => content.catalog.lessons.filter(pred);
export const areaOf = (id) => content.catalog.areas.find((a) => a.id === id);
