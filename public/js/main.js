// Entry point: boot order, migrations, service worker, test hooks.
import { $, esc, toast } from './util.js';
import { store, migrateSettings } from './store.js';
import { openDB, db } from './db.js';
import { initLog, log } from './log.js';
import { content, loadCatalog } from './content.js';
import { offline, initOffline, onAudioCached, autoUpdate } from './offline.js';
import * as P from './player.js';
import { ui, applyTheme, applyFont, applyOptions, syncControls, renderHome, showHome, showPlayer, openSettings, refreshViews } from './ui.js';

const { player, loadLesson } = P;

/** v2 resume position was {lv, ls} indices into level1..4; those lessons kept ids "<lv+1>-<ls+1>". */
function legacyIdFor(lv, ls) {
  const id = `${lv + 1}-${String(ls + 1).padStart(2, '0')}`;
  return content.byId.has(id) ? id : null;
}

async function boot() {
  applyTheme(); applyFont();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'audio-cached') onAudioCached(e.data.url, player.data && { ...player.data, id: player.id, hash: player.meta?.hash });
    });
  }
  await openDB();
  await initLog();
  await loadCatalog();
  const migrated = migrateSettings(legacyIdFor);
  if (migrated.length) log('migrate cài đặt', migrated.join(', '));
  applyOptions(); syncControls();

  // offline records + v2 cache migration need the catalog; do it before restoring the position
  const off = await initOffline().catch((e) => { log('LỖI offline init', e.message); return {}; });

  const pos = store.get('pos', null);
  if (pos && pos.id && (content.byId.has(pos.id) || offline.records.has(pos.id))) {
    try {
      await loadLesson(pos.id, { line: pos.line || 0, en: pos.en, t: (pos.line || 0) > 0 ? undefined : (pos.t > 1 ? pos.t : 0) });
      // open the tab/group last browsed; fall back to the playing lesson's group for older saves
      const m = content.byId.get(pos.id);
      if (m && store.get('group', null) == null) { ui.area = m.area; ui.group = m.group; }
    } catch (e) { log('không khôi phục được vị trí', e.message); }
  }
  // reopen the screen that was on top when the app was closed (lesson list or transcript)
  const onPlayer = player.id && (location.hash === '#play' || store.get('screen', 'home') === 'play');
  history.replaceState(null, '', location.pathname);
  showHome();
  if (onPlayer) showPlayer();
  log('mở app', `${player.id ? `tiếp tục ${player.id} câu ${player.line + 1}` : ''} · nội dung ${content.catalog.version}${off.migrated ? ` · migrate ${off.migrated} bài offline` : ''}`);
  refreshViews();
  autoUpdate().then((r) => { if (r && r.done) toast(`Đã cập nhật ${r.done} bài đã tải`); }).catch(() => {});
}

// Test / debugging hooks (read-only use from DevTools and tools/e2e_test.mjs).
window.__app = { player, P, ui, content, offline, store, db, renderHome, showPlayer, openSettings, refreshViews,
  logEntries: () => import('./log.js').then((m) => m.logEntries()) };

boot().catch((e) => {
  console.error(e);
  document.body.innerHTML = `<p style="padding:20px">Không tải được dữ liệu: ${esc(e.message)}</p>`;
});
