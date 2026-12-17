// Views: home (lesson list), player (transcript), settings sheet. Logic moved from v2 app.js.
import { $, $$, esc, fmt, mb, toast } from './util.js';
import { store } from './store.js';
import { content } from './content.js';
import { player, loadLesson, playLine, stepLine, stepLesson, togglePlay, seekTo, setRepeat, setSpeed, lineIndexAt } from './player.js';
import { offline, isOffline, hasUpdate, download, cancelDownload, remove, pendingUpdates, downloadedBytes, storageInfo } from './offline.js';
import { log, logEntries, onLog, clearLog } from './log.js';
import { exportBackup, importBackup } from './backup.js';
import { sayWord, stopWord } from './vocab-audio.js';

// Two independent on/off toggles. The player still has one repeat mode, derived from them:
// sentence on -> 'line' (wins while on), else lesson on -> 'one', else 'all' (continue to the next lesson).
const SPEED_CHOICES = [0.5, 0.75, 1, 1.1, 1.25, 1.5];
// player.repeat is the source of truth; 'repeat.lesson' only remembers the lesson toggle while 'line' is on.
const rep = { line: player.repeat === 'line', lesson: player.repeat === 'one' || (player.repeat === 'line' && store.get('repeat.lesson', false)) };
const repeatMode = () => (rep.line ? 'line' : rep.lesson ? 'one' : 'all');
if (player.repeat === 'off') setRepeat('all');   // the old 'stop after this lesson' mode has no toggle any more

export const ui = {
  area: store.get('area', 'general'),
  group: store.get('group', null),
  showVi: store.get('showVi', false),
  hideEn: store.get('hideEn', false),
  follow: store.get('follow', true),
  theme: store.get('theme', 'auto'),
  fontSize: store.get('fontSize', 17),
};
const A = player.audio;
const isHome = () => !$('#home').classList.contains('hidden');
const settingsOpen = () => !$('#settings').classList.contains('hidden');

/* ---------- theme & font ---------- */
export function applyTheme() {
  document.documentElement.dataset.theme = ui.theme;
  $$('#themeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.theme === ui.theme));
  const dark = ui.theme === 'dark' || (ui.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]').content = dark ? '#0f1214' : '#0f766e';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
$$('#themeSeg button').forEach((b) => b.onclick = () => { ui.theme = b.dataset.theme; store.set('theme', ui.theme); applyTheme(); });
export function applyFont() {
  document.documentElement.style.setProperty('--fs', ui.fontSize + 'px');
  $('#fontVal').textContent = ui.fontSize;
}
$('#fontDown').onclick = () => { ui.fontSize = Math.max(13, ui.fontSize - 1); store.set('fontSize', ui.fontSize); applyFont(); };
$('#fontUp').onclick = () => { ui.fontSize = Math.min(30, ui.fontSize + 1); store.set('fontSize', ui.fontSize); applyFont(); };

/* ---------- home ---------- */
const groupLessons = (a, g) => content.catalog.lessons.filter((l) => l.area === a.id && l.group === g.id);
// areas / groups without lessons yet are not shown
const visibleGroups = (a) => a.groups.filter((g) => groupLessons(a, g).length);
const visibleAreas = () => content.catalog.areas.filter((a) => visibleGroups(a).length);
function currentArea() { const v = visibleAreas(); return v.find((a) => a.id === ui.area) || v[0] || content.catalog.areas[0]; }
function currentGroup() { const a = currentArea(), v = visibleGroups(a); return v.find((g) => g.id === ui.group) || v[0] || a.groups[0]; }
const LEVEL_VI = { beginner: 'Cơ bản', elementary: 'Sơ cấp', intermediate: 'Trung cấp', 'upper-intermediate': 'Trung cao', advanced: 'Nâng cao' };

export function renderHome() {
  const area = currentArea(), group = currentGroup();
  ui.area = area.id; ui.group = group.id;
  store.set('area', ui.area); store.set('group', ui.group);  // reopen on the tab/group last browsed
  $('#areaTabs').classList.toggle('hidden', visibleAreas().length < 2);
  $('#areaTabs').innerHTML = visibleAreas().map((a) =>
    `<button data-a="${a.id}" class="${a.id === area.id ? 'on' : ''}">${esc(a.title)}</button>`).join('');
  $$('#areaTabs button').forEach((b) => b.onclick = () => { ui.area = b.dataset.a; ui.group = null; store.set('area', ui.area); renderHome(); });
  $('#levelTabs').innerHTML = visibleGroups(area).map((g, i) =>
    `<button data-g="${g.id}" class="${g.id === group.id ? 'on' : ''}">${area.id === 'general' ? `Level ${i + 1} · ` : ''}${esc(g.titleVi || g.title)}</button>`).join('');
  $$('#levelTabs button').forEach((b) => b.onclick = () => { ui.group = b.dataset.g; store.set('group', ui.group); renderHome(); });

  const lessons = groupLessons(area, group);
  const total = lessons.reduce((a, l) => a + l.duration, 0);
  const got = lessons.filter((l) => isOffline(l.id));
  const size = downloadedBytes(new Set(got.map((l) => l.id)));
  const all = got.length === lessons.length && !got.some((l) => hasUpdate(l.id));
  $('#levelInfo').textContent = `${lessons.length} bài · ${Math.round(total / 60)} phút · offline ${got.length}/${lessons.length}${size ? ' (' + mb(size) + ')' : ''}`;
  if (!offline.downloading) { $('#dlLevel').disabled = all; $('#dlLevel').textContent = all ? '✓ Đã tải' : '⬇ Tải level'; }
  $('#rmLevel').classList.toggle('hidden', !got.length);
  $('#lessonList').innerHTML = lessons.map((l, i) => {
    const cur = l.id === player.id;
    const mark = hasUpdate(l.id) ? '<span class="off" title="Có bản cập nhật">↻</span>' : isOffline(l.id) ? '<span class="off" title="Có sẵn offline">✓</span>' : '';
    return `<li data-id="${l.id}" class="${cur ? 'cur' : ''}">
      <span class="num">${cur ? '♪' : i + 1}</span>
      <div class="meta"><div class="t">${esc(l.title)}</div><div class="s">${esc(l.titleVi)}${area.id !== 'general' && LEVEL_VI[l.level] ? ' · ' + LEVEL_VI[l.level] : ''} · ${fmt(l.duration)}</div></div>${mark}</li>`;
  }).join('');
  $$('#lessonList li').forEach((li) => li.onclick = async () => {
    const id = li.dataset.id;
    if (id === player.id) { showPlayer(); return; }
    try { await loadLesson(id, { autoplay: true, queue: content.catalog.lessons.filter((l) => l.area === area.id).map((l) => l.id) }); showPlayer(); }
    catch (e) { toast(e.message, 3500); }
  });
}

/* ---------- player view ---------- */
/* The lesson list's scroll position, per tab/group: kept when opening a lesson and when the app is closed. */
const scrollKey = () => `${ui.area}/${ui.group}`;
function saveHomeScroll() { if (!$('#home').classList.contains('hidden')) store.set('homeScroll', { k: scrollKey(), y: Math.round(window.scrollY) }); }
document.addEventListener('visibilitychange', () => { if (document.hidden) saveHomeScroll(); });
window.addEventListener('pagehide', saveHomeScroll);

export function showPlayer() {
  if (!player.id) return;
  saveHomeScroll(); store.set('screen', 'play');
  $('#home').classList.add('hidden'); $('#player').classList.remove('hidden');
  if (location.hash !== '#play') history.pushState(null, '', '#play');
  window.scrollTo(0, 0);
  scrollToLine(true);
}
export function showHome() {
  $('#player').classList.add('hidden'); $('#home').classList.remove('hidden');
  store.set('screen', 'home');
  renderHome();
  const s = store.get('homeScroll', null);
  window.scrollTo(0, s && s.k === scrollKey() ? s.y : 0);
}
window.addEventListener('popstate', () => {
  if (settingsOpen()) $('#settings').classList.add('hidden');
  if (location.hash !== '#play') showHome();
});

function renderTranscript() {
  const m = player.meta, d = player.data;
  const area = content.catalog.areas.find((a) => a.id === m.area);
  const group = area?.groups.find((g) => g.id === m.group);
  const list = player.queue;
  $('#pTitle').textContent = m.title;
  $('#pSub').textContent = [m.titleVi, group && (group.titleVi || group.title), `Bài ${list.indexOf(player.id) + 1}/${list.length}`,
    player.offlineCopy ? 'offline' : ''].filter(Boolean).join(' · ');
  $('#transcript').innerHTML = d.lines.map((ln, i) => {
    const sp = d.speakers?.[ln.s];
    return `<li data-i="${i}">
      <button class="spk ${ln.s}" title="${esc(sp?.name || '')} — phát từ câu này">${ln.s}</button>
      <div class="txt">${sp?.name ? `<div class="who">${esc(sp.name)}</div>` : ''}<div class="en">${esc(ln.en)}</div><div class="vi">${esc(ln.vi)}</div></div>
    </li>`;
  }).join('');
  $$('#transcript li').forEach((li) => {
    li.querySelector('.spk').onclick = (e) => { e.stopPropagation(); playLine(+li.dataset.i); };
    li.querySelector('.txt').onclick = () => li.classList.toggle('open');
  });
  stopWord();
  $('#vocab').innerHTML = (d.vocab || []).map((v, i) =>
    `<li><div class="vt"><b>${esc(v.w)}</b><span class="ipa">${esc(v.ipa || '')}</span>${v.pos ? `<span class="pos">${esc(v.pos)}</span>` : ''}<div>${esc(v.vi)}</div>${v.example ? `<div class="ex">${esc(v.example)}</div>` : ''}</div><button class="say" data-i="${i}" aria-label="Nghe phát âm: ${esc(v.w)}" aria-pressed="false">🔊</button></li>`).join('');
  $('#vocab').onclick = (e) => { const b = e.target.closest('.say'); if (b) sayWord(d.vocab[+b.dataset.i].w, b); };
  $('#vocabBox').classList.toggle('hidden', !(d.vocab || []).length);
}

function highlight() {
  const lis = $('#transcript').children;
  for (let k = 0; k < lis.length; k++) lis[k].classList.toggle('now', k === player.line);
  scrollToLine();
}
function scrollToLine(instant) {
  if (!ui.follow || $('#player').classList.contains('hidden') || document.hidden) return;
  const el = $('#transcript').children[player.line];
  if (el) el.scrollIntoView({ block: 'center', behavior: instant ? 'auto' : 'smooth' });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) scrollToLine(true); });

export function applyOptions() {
  document.body.classList.toggle('show-vi', ui.showVi);
  document.body.classList.toggle('hide-en', ui.hideEn);
  $('#optVi').checked = ui.showVi; $('#optHideEn').checked = ui.hideEn; $('#optFollow').checked = ui.follow;
}
$('#optVi').onchange = (e) => { ui.showVi = e.target.checked; store.set('showVi', ui.showVi); applyOptions(); };
$('#optHideEn').onchange = (e) => { ui.hideEn = e.target.checked; store.set('hideEn', ui.hideEn); applyOptions(); };
$('#optFollow').onchange = (e) => { ui.follow = e.target.checked; store.set('follow', ui.follow); if (ui.follow) scrollToLine(); };
$('#back').onclick = () => { if (location.hash === '#play') history.back(); else showHome(); };
$('#barInfo').onclick = () => { if ($('#player').classList.contains('hidden')) showPlayer(); };

/* ---------- bottom bar ---------- */
let seeking = false;
function syncBar() {
  const d = A.duration || player.meta?.duration || 1;
  if (!seeking) $('#seek').value = Math.round((A.currentTime / d) * 1000);
  $('#tCur').textContent = fmt(A.currentTime);
}
function syncPlayBtn() {
  $('#btnPlay').textContent = A.paused ? '▶' : '⏸';
  $('#btnPlay').classList.toggle('playing', !A.paused);
}
const speedLabel = (s) => (Number.isInteger(s) ? s.toFixed(1) : String(s)) + 'x';
function setToggle(btn, on) {
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', String(on));
  btn.querySelector('.st').textContent = on ? 'BẬT' : 'TẮT';
}
export function syncControls() {
  // keep the toggles truthful if the mode was set elsewhere
  if (player.repeat === 'line') rep.line = true;
  else if (player.repeat === 'one') { rep.lesson = true; rep.line = false; }
  else { rep.lesson = false; rep.line = false; }
  store.set('repeat.lesson', rep.lesson);
  setToggle($('#btnRepLesson'), rep.lesson);
  setToggle($('#btnRepLine'), rep.line);
  const opts = SPEED_CHOICES.includes(player.speed) ? SPEED_CHOICES : [...SPEED_CHOICES, player.speed].sort((a, b) => a - b);
  $('#selSpeed').innerHTML = opts.map((s) => `<option value="${s}"${s === player.speed ? ' selected' : ''}>${speedLabel(s)}</option>`).join('');
}
$('#seek').addEventListener('input', () => {
  seeking = true;
  $('#tCur').textContent = fmt(($('#seek').value / 1000) * (A.duration || player.meta.duration));
});
$('#seek').addEventListener('change', () => { seekTo(($('#seek').value / 1000) * (A.duration || player.meta.duration)); seeking = false; });
$('#btnPlay').onclick = togglePlay;
$('#btnNext').onclick = () => stepLesson(1, 'nút bài sau');
$('#btnPrev').onclick = () => { if (A.currentTime > 3) playLine(0); else stepLesson(-1, 'nút bài trước'); };
$('#btnNextLine').onclick = () => stepLine(1);
$('#btnPrevLine').onclick = () => stepLine(-1);
function toggleRepeat(which) {
  rep[which] = !rep[which];
  store.set('repeat.lesson', rep.lesson);
  setRepeat(repeatMode());
  toast(`Lặp ${which === 'line' ? 'câu' : 'bài'}: ${rep[which] ? 'BẬT' : 'TẮT'}`, 1200);
}
$('#btnRepLesson').onclick = () => toggleRepeat('lesson');
$('#btnRepLine').onclick = () => toggleRepeat('line');
$('#selSpeed').onchange = (e) => setSpeed(Number(e.target.value));
new ResizeObserver(() => document.documentElement.style.setProperty('--bar-h', $('#bar').offsetHeight + 'px')).observe($('#bar'));
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.code === 'ArrowRight') stepLine(1);
  else if (e.code === 'ArrowLeft') stepLine(-1);
});

player.events.on('lesson', ({ startT, stale }) => {
  const m = player.meta;
  $('#bar').classList.remove('hidden');
  $('#barTitle').textContent = `${m.title}${m.titleVi ? ' · ' + m.titleVi : ''}`;
  $('#tDur').textContent = fmt(m.duration || 0);
  $('#tCur').textContent = fmt(startT);
  $('#seek').value = Math.round((startT / (m.duration || 1)) * 1000);
  renderTranscript(); highlight();
  if (isHome()) renderHome();
  if (stale) toast('Đang phát bản đã tải trước đó (có bản mới khi online)', 2500);
});
player.events.on('line', highlight);
player.events.on('time', syncBar);
player.events.on('state', syncPlayBtn);
player.events.on('settings', syncControls);
player.events.on('error', () => {
  if (player.id && !isOffline(player.id)) toast('Không tải được bài này (chưa tải offline, mất mạng?)', 3500);
});

/* ---------- settings ---------- */
$$('[data-open-settings]').forEach((b) => b.onclick = openSettings);
export function openSettings() { $('#settings').classList.remove('hidden'); renderLog(); renderOffline(); renderAbout(); }
$('#closeSettings').onclick = () => $('#settings').classList.add('hidden');
$('#settings').onclick = (e) => { if (e.target.id === 'settings') $('#settings').classList.add('hidden'); };

function renderLog() { $('#logView').textContent = logEntries().slice().reverse().join('\n') || '(trống)'; }
onLog(() => { if (settingsOpen()) renderLog(); });
$('#logClear').onclick = () => clearLog();
$('#logCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(logEntries().join('\n')); toast('Đã sao chép nhật ký'); } catch { toast('Không sao chép được'); }
};

function renderAbout() {
  const c = content.catalog;
  $('#appVer').textContent = `app ${self.BUILD?.version || '?'} · nội dung ${c.version}${content.source === 'last-good' ? ' (bản dự phòng)' : ''}`;
}

export async function renderOffline() {
  const lessons = content.catalog.lessons;
  const got = lessons.filter((l) => isOffline(l.id));
  const total = lessons.reduce((a, l) => a + (l.size || 0), 0);
  let html = `Đã tải <b>${got.length}/${lessons.length}</b> bài · <b>${mb(downloadedBytes())}</b> / ${mb(total)}`;
  html += '<br>' + content.catalog.areas.flatMap((a) => a.groups.map((g, i) => {
    const ls = groupLessons(a, g);
    return `${a.id === 'general' ? 'Level ' + (i + 1) : esc(g.title)}: ${ls.filter((l) => isOffline(l.id)).length}/${ls.length}`;
  })).join(' · ');
  const orphan = [...offline.records.keys()].filter((id) => !content.byId.has(id)).length;
  if (orphan) html += `<br>${orphan} bài đã tải không còn trong danh mục (vẫn nghe được, có thể xóa).`;
  const upd = pendingUpdates();
  $('#updBox').classList.toggle('hidden', !upd.length);
  $('#updInfo').textContent = `${upd.length} bài đã tải có bản mới. Bản cũ vẫn nghe được cho tới khi cập nhật xong.`;
  const st = await storageInfo();
  if (st.quota) html += `<br><span class="muted">Bộ nhớ app đang dùng: ${mb(st.usage)} / còn trống ~${mb(Math.max(0, st.quota - st.usage))}${st.persisted ? ' · được giữ lâu dài' : ''}</span>`;
  $('#offlineInfo').innerHTML = html;
  if (!offline.downloading) {
    const all = got.length === lessons.length;
    $('#dlAll').disabled = all; $('#dlAll').textContent = all ? '✓ Đã tải tất cả' : `⬇ Tải tất cả (${mb(total - downloadedBytes())})`;
  }
  $('#rmAll').disabled = !offline.records.size;
  const pend = store.get('restore.pendingDownloads', []).filter((id) => content.byId.has(id) && !isOffline(id));
  $('#restoreDl').classList.toggle('hidden', !pend.length);
  $('#restoreDl').textContent = `⬇ Tải lại ${pend.length} bài từ bản sao lưu`;
}

export function refreshViews() { if (isHome()) renderHome(); if (settingsOpen()) renderOffline(); }
offline.events.on('change', refreshViews);

async function runDownload(metas, btn) {
  if (!navigator.onLine) { toast('Đang không có mạng'); return; }
  const others = [$('#dlLevel'), $('#dlAll'), $('#updNow'), $('#restoreDl')];
  others.forEach((b) => (b.disabled = true));
  $$('.dl-cancel').forEach((b) => b.classList.remove('hidden'));
  try {
    const r = await download(metas, { onProgress: (d, n) => (btn.textContent = `⬇ ${d}/${n}`) });
    toast(r.cancelled ? `Đã hủy (${r.done} bài đã tải xong được giữ lại)` : r.failed ? `Lỗi ${r.failed} bài, hãy thử lại` : `Đã tải ${r.done} bài (${mb(r.bytes)})`, 3000);
  } catch (e) { toast(e.message, 4000); }
  others.forEach((b) => (b.disabled = false));
  $$('.dl-cancel').forEach((b) => b.classList.add('hidden'));
  refreshViews();
}
$$('.dl-cancel').forEach((b) => b.onclick = cancelDownload);
$('#dlLevel').onclick = () => runDownload(groupLessons(currentArea(), currentGroup()), $('#dlLevel'));
$('#dlAll').onclick = () => runDownload(content.catalog.lessons, $('#dlAll'));
$('#updNow').onclick = () => runDownload(pendingUpdates(), $('#updNow'));
$('#restoreDl').onclick = () => runDownload(store.get('restore.pendingDownloads', []).map((id) => content.byId.get(id)).filter(Boolean), $('#restoreDl'));
async function confirmRemove(ids, label) {
  if (!confirm(`Xóa audio đã tải của ${label}? (có thể tải lại sau)`)) return;
  await remove(ids); toast('Đã xóa');
}
$('#rmLevel').onclick = () => {
  const g = currentGroup();
  confirmRemove(groupLessons(currentArea(), g).map((l) => l.id).filter(isOffline), g.title);
};
$('#rmAll').onclick = () => confirmRemove([...offline.records.keys()], 'tất cả các bài');

/* backup / restore */
$('#backupBtn').onclick = async () => {
  const { blob, name } = await exportBackup();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  log('sao lưu dữ liệu', name);
};
$('#restoreBtn').onclick = () => $('#restoreFile').click();
$('#restoreFile').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const summary = await importBackup(await f.text(), (s) => confirm(`Khôi phục bản sao lưu ngày ${s.date}?\n${s.text}\nCài đặt hiện tại sẽ được thay bằng bản sao lưu; dữ liệu học tập được gộp, không xóa.`));
    if (summary) { toast('Đã khôi phục, đang tải lại…'); setTimeout(() => location.reload(), 800); }
  } catch (err) { toast('File sao lưu không hợp lệ: ' + err.message, 4000); }
};
