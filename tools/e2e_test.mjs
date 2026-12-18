// End-to-end tests in headless Edge/Chrome via the DevTools protocol (no dependencies).
// Usage: node tools/e2e_test.mjs <outDir>
//
// Serves the app itself (port 8766) so it can: switch the served build (v2 → v3 upgrade test),
// shut the server down (real offline: DevTools network emulation does not cover the service worker),
// slow down audio responses (cancel test) and hide files (failed update test).
//
// Part A = the 31 regression tests from v2 (same scenarios, adapted to the v3 module API).
// Part B = phase-0 tests (migration, content update, rollback, backup/restore, quota, media session, layouts).
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync, existsSync, readFileSync, statSync, cpSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, extname, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(process.argv[2] || './e2e-out');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = join(ROOT, 'public');
const LEGACY = join(ROOT, 'build_cache', 'legacy_v2', 'public');
const PORT = 8766;
const BASE = `http://localhost:${PORT}/`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json' };

/* ---------------- test web server ---------------- */
const srv = { root: PUB, audioDelay: 0, hide: new Set(), override: new Map() };
let server;
function startServer() {
  server = createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, BASE).pathname);
    if (p.endsWith('/')) p += 'index.html';
    if (srv.override.has(p)) { const b = Buffer.from(srv.override.get(p)); res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'text/plain', 'Content-Length': b.length }); res.end(b); return; }
    const f = join(srv.root, p);
    if (srv.hide.has(p) || !f.startsWith(srv.root) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    if (p.includes('/audio/')) { srv.onAudio && srv.onAudio(); if (srv.audioDelay) await new Promise((r) => setTimeout(r, srv.audioDelay)); }
    const buf = readFileSync(f);
    const type = TYPES[extname(f)] || 'application/octet-stream';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const s = m[1] ? +m[1] : 0, e = m[2] ? +m[2] : buf.length - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${s}-${e}/${buf.length}`, 'Accept-Ranges': 'bytes', 'Content-Length': e - s + 1 });
      res.end(buf.subarray(s, e + 1));
    } else { res.writeHead(200, { 'Content-Type': type, 'Content-Length': buf.length, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' }); res.end(buf); }
  });
  return new Promise((r) => server.listen(PORT, r));
}
function stopServer() { return new Promise((r) => { server.closeAllConnections(); server.close(r); }); }

/* ---------------- browser ---------------- */
const BROWSERS = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const EXE = BROWSERS.find((b) => existsSync(b));
mkdirSync(OUT, { recursive: true });
rmSync(`${OUT}/profile`, { recursive: true, force: true });
await startServer();
const proc = spawn(EXE, ['--headless=new', '--disable-gpu', '--remote-debugging-port=9334', '--mute-audio',
  `--user-data-dir=${OUT}/profile`, '--autoplay-policy=no-user-gesture-required', 'about:blank']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 60; i++) { try { targets = await (await fetch('http://127.0.0.1:9334/json')).json(); if (targets.find((t) => t.type === 'page')) break; } catch {} await sleep(250); }
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error('eval: ' + expr.slice(0, 120) + ' → ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
  return r.result?.result?.value;
};
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const waitFor = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(150); } return false; };
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info: String(info) }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const section = (t) => { console.log(`\n== ${t}`); results.push({ section: t }); };

// v3 helpers available in the page after each navigation
const HELPERS = `window.A=__app; window.P=__app.P; window.player=__app.player; window.audio=__app.player.audio;
  window.lessonsIn=(g)=>__app.content.catalog.lessons.filter(l=>l.area==='general'&&l.group===g);
  window.legacyIn=(g)=>lessonsIn(g).filter(l=>/^\\d-\\d\\d$/.test(l.id));
  window.logHas=async(re)=>(await __app.logEntries()).some(l=>re.test(l)); true`;
const nav = async (url = BASE) => {
  await send('Page.navigate', { url });
  const ok = await waitFor(`document.readyState==='complete' && window.__app && __app.content.catalog && document.querySelectorAll('#lessonList li').length>0`, 15000);
  if (ok) await ev(HELPERS);
  await sleep(400);
  return ok;
};
const viewport = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });

await send('Runtime.enable'); await send('Page.enable');
await viewport(390, 844);
await send('Emulation.setTouchEmulationEnabled', { enabled: true });

/* ======================= B1. upgrade from v2 (run first: needs a fresh profile) ======================= */
section('B1. Nâng cấp từ bản v2 (dữ liệu thật của v2)');
srv.root = LEGACY;
await send('Page.navigate', { url: BASE });
await waitFor(`window.state && state.data && document.querySelectorAll('#lessonList li').length===15`, 10000);
await waitFor(`!!navigator.serviceWorker.controller`, 8000);
// v2 user: downloads level 1, listens to 3-05 up to sentence 7, has a playback log
await ev(`state.levelIdx=0; renderHome(); document.querySelector('#dlLevel').click()`);
const v2dl = await waitFor(`state.data.levels[0].lessons.every(l => state.cached.has(l.audio))`, 30000);
await ev(`loadLesson({lv:2, ls:4}, {autoplay:true})`); await waitFor(`audio.readyState >= 1`);
await ev(`playLine(6)`); await sleep(1500); await ev(`audio.pause(); savePos()`);
const v2keys = await ev(`caches.open('audio-v1').then(c=>c.keys()).then(k=>k.length)`);
const v2log = await ev(`JSON.parse(localStorage.getItem('led.log')||'[]').length`);
check('v2: chuẩn bị dữ liệu (tải level 1, nghe 3-05 câu 7)', v2dl && v2keys >= 15, `${v2keys} file audio trong cache v2, ${v2log} dòng log`);
// deploy v3 → reload (new index.html + modules), then reload once more under the new service worker
srv.root = PUB;
await nav(); await sleep(1500); await nav();
await waitFor(`__app.offline.records.size >= 15`, 10000);
check('Migrate: vị trí nghe v2 {lv,ls} → id bài, đúng câu',
  await ev(`player.id === '3-05' && player.line === 6`), await ev(`player.id + ' câu ' + (player.line + 1)`));
// v2 keys left after migration = lessons whose text (and so audio) changed since v2; those must be kept, not migrated
const v2left = await ev(`caches.open('audio-v1').then(c=>c.keys()).then(k=>k.map(r=>/\\/audio\\/([a-z0-9-]+)\\.mp3\\?v=([0-9a-f]{8})$/.exec(r.url)).filter(Boolean).map(m=>[m[1],m[2]]))`);
const changedIds = v2left.map(([id]) => id);
check('Migrate: 15 bài offline của v2 → bài không đổi nội dung thành bản tải v3 (không tải lại)',
  await ev(`legacyIn('beginner').length === 15 && legacyIn('beginner').filter(l => !${JSON.stringify(changedIds)}.includes(l.id)).every(l => __app.offline.records.has(l.id))`),
  `${await ev('__app.offline.records.size')} bài migrate, ${changedIds.length} bài đã đổi nội dung: ${changedIds.join(' ') || '-'}`);
check('Migrate: khóa cache v2 (?v=) chỉ còn ở bài đã đổi nội dung (giữ, không xóa)',
  await ev(`${JSON.stringify(v2left)}.every(([id,h]) => __app.content.byId.get(id).audio !== 'audio/' + id + '.' + h + '.mp3')`), changedIds.join(' ') || 'không còn');
check('Migrate: nhật ký v2 chuyển sang IndexedDB', await ev(`__app.db.count('log').then(n => n >= ${v2log})`), `${await ev(`__app.db.count('log')`)} dòng`);
check('Migrate: cài đặt đánh dấu schema 3, giữ bản sao vị trí cũ', await ev(`__app.store.get('schema')===3 && !!__app.store.get('migrated.pos.v2')`));
check('Migrate: cache shell v2 đã dọn, cache audio giữ nguyên', await ev(`caches.keys().then(k => !k.includes('shell-v2') && k.includes('audio-v1'))`), await ev(`caches.keys().then(k=>k.join(','))`));
await stopServer();
await nav();
// a lesson migrated from v2 if any is still unchanged, otherwise any lesson that is offline after the upgrade
const migratedId = await ev(`legacyIn('beginner').map(l => l.id).find(id => __app.offline.records.has(id)) || [...__app.offline.records.keys()][0] || ''`);
if (migratedId) await ev(`P.loadLesson('${migratedId}', {autoplay:true})`);
check('Migrate: tắt server, bài offline sau nâng cấp (từ v2 nếu còn bài không đổi) vẫn phát', !!migratedId && await waitFor(`!audio.paused && audio.currentTime > 2`, 8000), `${migratedId || 'không có bài offline'} src=${await ev('audio.src.split("/").pop()')}`);
await ev(`P.pause()`);
await startServer();

// clean slate for part A (same starting state as the v2 regression suite)
await nav();
await ev(`(async()=>{ const c=await caches.open('audio-v1'); for (const k of await c.keys()) await c.delete(k);
  await __app.db.clear('downloads'); __app.offline.records.clear(); localStorage.removeItem('led.pos'); return true })()`);
await nav();

/* ======================= A. regression suite (31 tests from v2) ======================= */
section('A. Hồi quy (31 test của v2)');
/* 1. first load */
const nBeg = await ev(`lessonsIn('beginner').length`);
check(`Trang chủ hiển thị đủ ${nBeg} bài level 1`, (await ev(`A.ui.group='beginner'; A.renderHome(); document.querySelectorAll('#lessonList li').length`)) === nBeg);
check('Không tràn ngang (mobile 390px)', (await ev(`document.documentElement.scrollWidth`)) <= 390);
check('Service worker điều khiển trang', await waitFor(`!!navigator.serviceWorker.controller`, 8000));
await shot('01-home');

/* 2. play a lesson, highlight, speed, pitch */
await ev(`document.querySelector('#lessonList li:nth-child(3)').click()`);
check('Phát bài khi chạm', await waitFor(`!audio.paused && audio.currentTime > 0.5`));
check('Câu đang đọc được tô sáng', await waitFor(`document.querySelector('#transcript li.now') !== null`));
check('Giữ cao độ khi đổi tốc độ (preservesPitch)', await ev(`audio.preservesPitch !== false`));
const speedOpts = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('#selSpeed option')].map(o => o.textContent))`));
const wantSpeeds = Array.from({ length: 21 }, (_, i) => { const s = Math.round((0.5 + i * 0.05) * 100) / 100; return (Number.isInteger(s) ? s.toFixed(1) : String(s)) + 'x'; });
check('Ô tốc độ có 21 mức 0.5x…1.5x, bước 0.05 (có 0.9x, 0.95x, 1.05x)', speedOpts.join(',') === wantSpeeds.join(','), speedOpts.join(','));
const speeds = [];
for (const v of [0.5, 0.95, 1, 1.05, 1.25, 1.5]) {
  await ev(`(() => { const s = document.querySelector('#selSpeed'); s.value = '${v}'; s.dispatchEvent(new Event('change')); return true })()`);
  speeds.push(await ev(`audio.playbackRate + '/' + document.querySelector('#selSpeed').selectedOptions[0].textContent`));
}
check('Chọn tốc độ áp dụng ngay (playbackRate đổi theo, ô hiện đúng giá trị)',
  speeds.join(',') === '0.5/0.5x,0.95/0.95x,1/1.0x,1.05/1.05x,1.25/1.25x,1.5/1.5x' && await ev(`!audio.paused`), speeds.join(','));
await ev(`P.setSpeed(1)`);

/* 3. next / previous sentence */
await ev(`P.playLine(2)`); await sleep(300);
await ev(`document.querySelector('#btnNextLine').click()`); await sleep(300);
const afterNext = await ev(`player.line`);
await ev(`document.querySelector('#btnPrevLine').click()`); await sleep(300);
const afterPrev = await ev(`player.line`);
const tAt = await ev(`Math.abs(audio.currentTime - player.data.lines[player.line].t0) < 0.6`);
check('Câu sau / câu trước', afterNext === 3 && afterPrev === 2 && tAt, `next→${afterNext}, prev→${afterPrev}`);

/* 4. tap sentence shows meaning */
await ev(`document.querySelector('#transcript li:nth-child(2) .txt').click()`);
check('Chạm câu → hiện nghĩa', await ev(`getComputedStyle(document.querySelector('#transcript li:nth-child(2) .vi')).display !== 'none'`));
await shot('02-player');

/* 5. repeat sentence */
await ev(`P.setRepeat('line'); P.playLine(1)`);
const l1 = await ev(`[player.data.lines[1].t0, player.data.lines[1].t1]`);
await sleep(((l1[1] - l1[0]) + 1.6) * 1000);
check('Lặp câu: quay lại đầu câu', await ev(`player.line === 1 && audio.currentTime < ${l1[1]} + 0.5 && !audio.paused`), `t=${await ev('audio.currentTime.toFixed(2)')}`);

/* 6. repeat lesson */
await ev(`P.setRepeat('one'); audio.currentTime = audio.duration - 0.6`);
await sleep(2000);
check('Lặp bài: hết bài phát lại từ đầu', await ev(`player.id === '1-03' && audio.currentTime < 3 && !audio.paused`));

/* 7. repeat all → auto next lesson, across level boundary */
await ev(`P.setRepeat('all'); audio.currentTime = audio.duration - 0.6`);
check('Lặp tất cả: tự chuyển bài kế tiếp', await waitFor(`player.id === '1-04' && !audio.paused && audio.currentTime > 0.2`, 6000));
const lastBeg = await ev(`lessonsIn('beginner').at(-1).id`), firstElem = await ev(`lessonsIn('elementary')[0].id`);
await ev(`P.loadLesson('${lastBeg}', {autoplay:true})`); await waitFor(`audio.readyState >= 1`);
await ev(`audio.currentTime = audio.duration - 0.6`);
check(`Hết level 1 (${lastBeg}) → sang bài đầu level 2 (${firstElem})`, await waitFor(`player.id === '${firstElem}' && !audio.paused`, 6000));

/* 8. off: stops at the end */
await waitFor(`audio.readyState >= 1 && isFinite(audio.duration)`);
await ev(`P.setRepeat('off'); audio.currentTime = audio.duration - 0.6`);
await sleep(2000);
check('Không lặp: dừng khi hết bài', await ev(`audio.paused && player.id === '${firstElem}'`));
await ev(`P.setRepeat('all')`);

/* 9. remember lesson + sentence after closing */
await ev(`P.loadLesson('3-05', {autoplay:true})`); await waitFor(`audio.readyState >= 1`);
await ev(`P.playLine(6)`); await sleep(1200);
const before = await ev(`player.id + '#' + player.line`);
await nav();
const after = await ev(`player.id + '#' + player.line`);
const tOk = await ev(`Math.abs(audio.currentTime - player.data.lines[6].t0) < 0.3`);
check('Mở lại app: đúng bài + đúng câu', before === after && tOk, `${before} → ${after}, t=${await ev('audio.currentTime.toFixed(2)')}`);
await ev(`document.querySelector('#btnPlay').click()`);
check('Mở lại app: bấm phát tiếp từ câu đó', await waitFor(`!audio.paused && player.line >= 6`));
await ev(`P.pause()`);

/* 9b. reopen on the screen, tab/group and scroll position that were open */
await ev(`A.showPlayer()`); await nav();
check('Mở lại app khi đang ở transcript: mở lại đúng màn transcript', await ev(`!document.querySelector('#player').classList.contains('hidden') && document.querySelector('#home').classList.contains('hidden')`));
await ev(`document.querySelector('#back').click()`); await sleep(300);
check('Từ transcript bấm quay lại: về danh sách', await ev(`!document.querySelector('#home').classList.contains('hidden')`));
await ev(`document.querySelector('#levelTabs button[data-g="intermediate"]').click()`); await sleep(200);
await ev(`window.scrollTo(0, 600)`); await sleep(200);
const yBefore = await ev(`Math.round(scrollY)`);
await nav(); await sleep(300);
check('Mở lại app khi đang xem danh sách: đúng tab/nhóm đã xem (không phát)', await ev(`A.ui.group === 'intermediate' && !document.querySelector('#home').classList.contains('hidden') && document.querySelector('#levelTabs .on')?.dataset.g === 'intermediate'`), await ev(`A.ui.group`));
check('Mở lại app: giữ vị trí cuộn danh sách', yBefore > 100 && Math.abs(await ev(`Math.round(scrollY)`) - yBefore) < 5, `${yBefore} → ${await ev('Math.round(scrollY)')}`);
await ev(`A.showPlayer()`); await ev(`window.scrollTo(0, 0); document.querySelector('#back').click()`); await sleep(300);
check('Mở bài rồi quay lại: danh sách giữ vị trí cuộn', Math.abs(await ev(`Math.round(scrollY)`) - yBefore) < 5, await ev('Math.round(scrollY)'));
// a lesson whose sentences moved (lines added/removed in an update) resumes at the same sentence text
await ev(`A.store.set('pos', { id: '3-05', line: 2, t: 0, en: player.data.lines[6].en })`); await nav();
check('Bài đổi số câu: mở lại đúng câu theo nội dung', await ev(`player.id === '3-05' && player.line === 6`), await ev(`player.line`));

/* 10. download level 1, size shown */
await ev(`A.ui.group='beginner'; A.renderHome(); document.querySelector('#dlLevel').click()`);
check('Tải level 1', await waitFor(`lessonsIn('beginner').every(l => __app.offline.records.has(l.id))`, 90000)); // ~1,000 vocab clips come with the level
await waitFor(`/offline ${nBeg}\\/${nBeg} /.test(document.querySelector('#levelInfo').textContent)`, 10000);
const info = await ev(`document.querySelector('#levelInfo').textContent`);
check('Hiển thị dung lượng đã tải của level', new RegExp(`offline ${nBeg}/${nBeg} \\(\\d+\\.\\d MB\\)`).test(info), info);
await ev(`A.openSettings()`); await sleep(500);
const oinfo = await ev(`document.querySelector('#offlineInfo').innerText`);
check('Cài đặt hiển thị tổng dung lượng', /MB/.test(oinfo), oinfo.replace(/\n/g, ' | '));
await shot('03-settings');
await ev(`document.querySelector('#closeSettings').click()`);

/* 11. real offline: web server shut down, reload, play a downloaded lesson */
await stopServer();
check('Server đã tắt hẳn', await fetch(BASE).then(() => false, () => true));
check('Offline: app mở được', await nav());
await ev(`P.loadLesson('1-08', {autoplay:true})`);
check('Offline: phát bài đã tải', await waitFor(`!audio.paused && audio.currentTime > 3`, 8000), `t=${await ev('audio.currentTime.toFixed(2)')}`);
await ev(`audio.currentTime = audio.duration - 4`); await sleep(1500);
check('Offline: tua tới cuối bài vẫn phát', await ev(`!audio.paused && audio.currentTime > audio.duration - 3.5`));
await ev(`P.pause(); A.ui.group='upper-intermediate'; A.renderHome(); document.querySelector('#lessonList li:nth-child(10)').click()`);
await sleep(2500);
check('Offline: bài chưa tải không phát, báo lỗi', await ev(`player.id !== '4-10' && audio.paused && /Không tải được/.test(document.querySelector('#toast').textContent)`),
  await ev(`document.querySelector('#toast').textContent`));
await startServer();

/* 12. delete level 1 */
await nav();
await ev(`window.confirm = () => true; A.ui.group='beginner'; A.renderHome(); document.querySelector('#rmLevel').click()`);
check('Xóa audio level 1', await waitFor(`lessonsIn('beginner').every(l => !__app.offline.records.has(l.id))`, 5000));
check('Xóa xong: cache thật sự trống', await ev(`caches.open('audio-v1').then(c=>c.keys()).then(k=>k.filter(r=>/audio\\/1-/.test(r.url)).length===0)`));

/* 13. theme + font size */
await ev(`A.openSettings(); document.querySelector('#themeSeg [data-theme=dark]').click()`);
const bgDark = await ev(`getComputedStyle(document.body).backgroundColor`);
await ev(`document.querySelector('#themeSeg [data-theme=light]').click()`);
const bgLight = await ev(`getComputedStyle(document.body).backgroundColor`);
check('Chế độ tối / sáng', bgDark !== bgLight, `${bgDark} / ${bgLight}`);
await ev(`document.querySelector('#themeSeg [data-theme=dark]').click()`);
for (let i = 0; i < 4; i++) await ev(`document.querySelector('#fontUp').click()`);
await ev(`document.querySelector('#closeSettings').click(); A.showPlayer()`);
const fs = await ev(`getComputedStyle(document.querySelector('#transcript .en')).fontSize`);
check('Đổi cỡ chữ', fs === '21px', fs);
await sleep(300);
await shot('04-player-dark-font21');

/* 14. button sizes for one-hand use */
const sizes = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('.controls .ctl')].map(b => Math.round(b.getBoundingClientRect().width)))`));
const playRect = JSON.parse(await ev(`JSON.stringify(document.querySelector('#btnPlay').getBoundingClientRect())`));
check('Nút điều khiển ≥ 44px, Play ≥ 56px, nằm nửa dưới màn hình', sizes.every((w) => w >= 44) && playRect.width >= 56 && playRect.top > 844 / 2, `${sizes}, play top=${Math.round(playRect.top)}`);
check('Không có lỗi JavaScript', errors.length === 0, errors.slice(0, 3).join(' | '));
const logLen = await ev(`__app.logEntries().then(l=>l.length)`);
check('Nhật ký phát có ghi sự kiện', logLen > 5, `${logLen} dòng`);

/* ======================= B2–B9. phase 0 ======================= */
section('B2. Cập nhật nội dung không làm mất bài đã tải');
// Build a fake "next release" in which lesson 1-02 changed (new text + new audio file name).
const UPD = join(OUT, 'release-next');
rmSync(UPD, { recursive: true, force: true });
cpSync(PUB, UPD, { recursive: true });
const cat = JSON.parse(readFileSync(join(PUB, 'data/catalog.json'), 'utf8'));
const L = cat.lessons.find((l) => l.id === '1-02');
const packMeta = cat.packs[L.pack];
const pack = JSON.parse(readFileSync(join(PUB, packMeta.url), 'utf8'));
pack.lessons['1-02'].lines[0].vi = pack.lessons['1-02'].lines[0].vi + ' (bản sửa)';
pack.lessons['1-02'].hash = 'updated001';
const newAudio = 'audio/1-02.ffff0001.mp3';
cpSync(join(PUB, cat.lessons.find((l) => l.id === '1-03').audio), join(UPD, newAudio));
pack.lessons['1-02'].lines = pack.lessons['1-03'].lines;   // timings must match the new audio file
const newPackUrl = packMeta.url.replace(/\.[0-9a-f]{8}\.json$/, '.ffff0002.json');
writeFileSync(join(UPD, newPackUrl), JSON.stringify(pack));
Object.assign(L, { hash: 'updated001', audio: newAudio, duration: cat.lessons.find((l) => l.id === '1-03').duration });
cat.packs[L.pack] = { ...packMeta, url: newPackUrl };
cat.version = cat.version + '-next'; cat.contentHash = 'ffff0003';
writeFileSync(join(UPD, 'data/catalog.json'), JSON.stringify(cat));

await nav();
await ev(`P.loadLesson('1-02')`);
await ev(`(async()=>{ await __app.offline.records; const m=__app.content.byId; return true })()`);
await ev(`import('./js/offline.js').then(o => o.download([__app.content.byId.get('1-01'), __app.content.byId.get('1-02')]))`);
const oldAudio = await ev(`__app.offline.records.get('1-02').audio`);
srv.root = UPD; srv.hide.add('/' + newAudio);                 // new release is live, but its new mp3 is not reachable yet
await nav();
await sleep(1500);                                            // autoUpdate runs and fails for 1-02
check('Có bản mới: app nhận biết bài 1-02 cần cập nhật', await ev(`import('./js/offline.js').then(o => o.hasUpdate('1-02'))`));
await ev(`P.loadLesson('1-02', {autoplay:true})`);
check('Bản mới chưa tải được → vẫn phát bản đã tải cũ (audio + chữ khớp nhau)',
  await waitFor(`!audio.paused && audio.currentTime > 1 && audio.src.endsWith('${oldAudio.split('/').pop()}')`, 8000), await ev('audio.src.split("/").pop()'));
await ev(`P.pause()`);
srv.hide.clear();
const upd = await ev(`import('./js/offline.js').then(o => o.download(o.pendingUpdates())).then(r => r.done)`);
const recNow = await ev(`JSON.stringify({audio: __app.offline.records.get('1-02').audio, hash: __app.offline.records.get('1-02').hash, vi: __app.offline.records.get('1-02').data.lines[0].vi})`);
check('Cập nhật xong: bản tải thay bằng bản mới', upd === 1 && recNow.includes(newAudio) && recNow.includes('updated001'), recNow);
check('Cập nhật xong: file audio cũ đã dọn khỏi cache, file mới có trong cache',
  await ev(`caches.open('audio-v1').then(async c => !(await c.match(new URL('${oldAudio}', location.href).href)) && !!(await c.match(new URL('${newAudio}', location.href).href)))`));
check('Bài khác (1-01) không bị tải lại', await ev(`__app.offline.records.get('1-01').hash === __app.content.byId.get('1-01').hash`));

section('B3. Rollback khi catalog mới bị lỗi');
srv.override.set('/data/catalog.json', '{"schema":3,"lessons":[],"areas":[]}');
await nav();
check('Catalog lỗi → dùng catalog tốt gần nhất, app vẫn chạy', await ev(`__app.content.source === 'last-good' && __app.content.catalog.lessons.length === ${cat.lessons.length}`), await ev(`__app.content.source + " " + __app.content.catalog.lessons.length`));
check('Nhật ký ghi lại việc dùng catalog dự phòng', await ev(`logHas(/catalog dự phòng/)`));
srv.override.delete('/data/catalog.json');
srv.root = PUB;
await nav();
check('Catalog sửa xong → quay về catalog mạng', await ev(`__app.content.source === 'network'`));

section('B4. Sao lưu / khôi phục + dữ liệu còn sau reload');
await ev(`__app.db.put('favorites', {id:'2-05', at: 1}).then(()=>__app.db.put('stats_daily', {date:'2026-12-14', seconds: 600}))`);
await nav();
check('Dữ liệu IndexedDB còn sau reload', await ev(`__app.db.get('favorites','2-05').then(r => !!r)`));
const backupText = await ev(`import('./js/backup.js').then(m => m.exportBackup()).then(b => b.blob.text())`);
const bk = JSON.parse(backupText);
check('File sao lưu có cài đặt + dữ liệu học + danh sách bài đã tải', bk.format === 'listen-english-backup' && bk.settings.fontSize === '21' && bk.stores.favorites.length === 1 && bk.downloads.length >= 1,
  `${Object.keys(bk.settings).length} cài đặt, ${bk.downloads.length} bài tải`);
await ev(`localStorage.setItem('led.fontSize','15'); __app.db.clear('favorites')`);
const restored = await ev(`import('./js/backup.js').then(m => m.importBackup(${JSON.stringify(backupText)}, () => true))`);
await nav();
check('Khôi phục: cài đặt + dữ liệu học trở lại', restored && await ev(`__app.store.get('fontSize') === 21 && __app.db.get('favorites','2-05').then(r => !!r)`));
check('Khôi phục: file sai định dạng bị từ chối, không đổi dữ liệu',
  await ev(`import('./js/backup.js').then(m => m.importBackup('{"format":"other"}', () => true)).then(() => false, () => __app.store.get('fontSize') === 21)`));

section('B5. Kiểm tra bộ nhớ trước khi tải + hủy tải');
// DevTools' Storage.overrideQuotaForOrigin does not change navigator.storage.estimate() in headless Edge
// (checked separately), so the estimate is simulated in the page: 4 MB free.
const before5 = await ev(`__app.offline.records.size`);
await ev(`window.__est = navigator.storage.estimate.bind(navigator.storage);
  navigator.storage.estimate = async () => ({ usage: 6e6, quota: 10e6 })`);
const quotaErr = await ev(`import('./js/offline.js').then(o => o.download(__app.content.catalog.lessons)).then(() => 'không lỗi', e => e.message)`);
await ev(`navigator.storage.estimate = window.__est`);
check('Không đủ bộ nhớ → từ chối tải, báo dung lượng cần (estimate giả lập)', /Không đủ bộ nhớ/.test(quotaErr) && before5 === await ev(`__app.offline.records.size`), quotaErr);
const ungot = await ev(`lessonsIn('intermediate').filter(l => !__app.offline.records.has(l.id)).length`);
srv.audioDelay = 400;
const t0 = Date.now(); let reqs = 0; const countReq = srv.onAudio = () => reqs++;
await ev(`window.__dl = import('./js/offline.js').then(o => o.download(lessonsIn('intermediate'))); true`);
await sleep(1300);
const reqsAtCancel = reqs, msAtCancel = Date.now() - t0;
await ev(`import('./js/offline.js').then(o => o.cancelDownload())`);
const cancelRes = await ev(`window.__dl.then(r => JSON.stringify(r))`);
srv.audioDelay = 0;
const cr = JSON.parse(cancelRes);
const kept = await ev(`lessonsIn('intermediate').filter(l => __app.offline.records.has(l.id)).length`);
const nInt = await ev(`lessonsIn('intermediate').length`);
check('Hủy tải: dừng giữa chừng, giữ lại các bài đã tải xong', cr.cancelled && cr.done > 0 && cr.done < ungot && kept === nInt - ungot + cr.done,
  `${ungot} bài cần tải, dừng sau ${cr.done}, level có ${kept}/${nInt}; lúc hủy: ${msAtCancel} ms, ${reqsAtCancel} request audio; ${cancelRes}`);

section('B6. Media Session (lệnh từ màn hình khóa / tai nghe — gọi trực tiếp handler)');
await ev(`P.loadLesson('2-03', {autoplay:true})`); await waitFor(`!audio.paused`);
check('Metadata màn hình khóa', await ev(`navigator.mediaSession.metadata.title.startsWith(player.meta.title)`), await ev(`navigator.mediaSession.metadata.title`));
await ev(`P.mediaHandlers.pause()`); await sleep(300);
const paused = await ev(`audio.paused`);
await ev(`P.mediaHandlers.play()`); await sleep(500);
check('Handler pause / play', paused && await ev(`!audio.paused`));
await ev(`P.mediaHandlers.nexttrack()`);
const nextOk = await waitFor(`player.id === '2-04' && !audio.paused`, 5000);
await ev(`P.mediaHandlers.previoustrack()`);
check('Handler next / previous (chuyển bài)', nextOk && await waitFor(`player.id === '2-03'`, 5000));
await ev(`P.playLine(3)`); await sleep(300); await ev(`P.mediaHandlers.seekforward()`); await sleep(300);
check('Handler tua tới = câu sau', await ev(`player.line === 4`));
await ev(`P.pause()`);

section('B7. Lặp câu ở 1.5x không lọt sang câu sau');
await ev(`P.setSpeed(1.5); P.setRepeat('line'); P.playLine(2)`);
const ln2 = await ev(`[player.data.lines[2].t1, player.data.lines[3].t0]`);
let maxT = 0;
for (let i = 0; i < 40; i++) { maxT = Math.max(maxT, await ev(`audio.currentTime`)); await sleep(100); }
check('Không phát quá đầu câu kế tiếp', maxT < ln2[1], `max t=${maxT.toFixed(2)}, câu sau bắt đầu ${ln2[1]}`);
await ev(`P.pause(); P.setSpeed(1); P.setRepeat('all')`);

section('B8. Bố cục 320px và 768px');
for (const [w, h] of [[320, 640], [768, 1024]]) {
  await viewport(w, h); await nav(); await ev(`A.showHome && 1`);
  const sw = await ev(`document.documentElement.scrollWidth`);
  const vis = await ev(`(() => { const r = document.querySelector('#btnPlay').getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth })()`);
  check(`Màn ${w}px: không tràn ngang, nút Play nằm trong màn hình`, sw <= w && vis, `scrollWidth=${sw}`);
  await shot(`05-home-${w}`);
}
await viewport(390, 844);

section('B9. Service worker tự đánh version');
await nav();
check('Tên cache shell = version của build', await ev(`caches.keys().then(k => k.includes('shell-' + self.BUILD.version))`), await ev(`self.BUILD.version`));

section('B11. Nút Lặp bài / Lặp câu / ô Tốc độ (giao diện)');
await nav();
await ev(`P.loadLesson('1-03', {autoplay:true})`); await waitFor(`!audio.paused && audio.currentTime > 0.3`);
const tog = (id) => ev(`(() => { const b = document.querySelector('#${id}'); return b.getAttribute('aria-pressed') + '|' + b.querySelector('.st').textContent + '|' + b.classList.contains('on') })()`);
const click = (id) => ev(`document.querySelector('#${id}').click(); true`);
check('Mặc định: Lặp bài TẮT, Lặp câu TẮT, chế độ phát liên tục',
  (await tog('btnRepLesson')) === 'false|TẮT|false' && (await tog('btnRepLine')) === 'false|TẮT|false' && (await ev(`player.repeat`)) === 'all');
// lesson repeat alone
await click('btnRepLesson');
check('Bật Lặp bài: nút hiện BẬT, Lặp câu vẫn TẮT', (await tog('btnRepLesson')) === 'true|BẬT|true' && (await tog('btnRepLine')) === 'false|TẮT|false' && (await ev(`player.repeat`)) === 'one');
await ev(`audio.currentTime = audio.duration - 0.6`); await sleep(2000);
check('Lặp bài (bấm từ nút): hết bài phát lại từ đầu cùng bài', await ev(`player.id === '1-03' && audio.currentTime < 3 && !audio.paused`));
await click('btnRepLesson');
check('Tắt Lặp bài: về phát liên tục', (await tog('btnRepLesson')) === 'false|TẮT|false' && (await ev(`player.repeat`)) === 'all');
// sentence repeat alone
await click('btnRepLine');
check('Bật Lặp câu: nút hiện BẬT, Lặp bài vẫn TẮT', (await tog('btnRepLine')) === 'true|BẬT|true' && (await tog('btnRepLesson')) === 'false|TẮT|false' && (await ev(`player.repeat`)) === 'line');
await ev(`P.playLine(2)`);
const l2b = await ev(`[player.data.lines[2].t0, player.data.lines[2].t1]`);
await sleep(((l2b[1] - l2b[0]) + 1.6) * 1000);
check('Lặp câu (bấm từ nút): hết câu quay lại đầu câu đó', await ev(`player.line === 2 && audio.currentTime < ${l2b[1]} + 0.5 && !audio.paused`), `t=${await ev('audio.currentTime.toFixed(2)')}`);
// switching back and forth
await click('btnRepLesson');
check('Bật cả hai: Lặp câu được ưu tiên, cả hai nút hiện BẬT', (await tog('btnRepLine')) === 'true|BẬT|true' && (await tog('btnRepLesson')) === 'true|BẬT|true' && (await ev(`player.repeat`)) === 'line');
await click('btnRepLine');
check('Tắt Lặp câu khi Lặp bài đang bật: chuyển sang lặp bài', (await tog('btnRepLine')) === 'false|TẮT|false' && (await tog('btnRepLesson')) === 'true|BẬT|true' && (await ev(`player.repeat`)) === 'one');
for (let i = 0; i < 6; i++) { await click(i % 2 ? 'btnRepLesson' : 'btnRepLine'); }
check('Bấm qua lại nhiều lần: trạng thái nút khớp chế độ phát', await ev(`(() => {
  const l = document.querySelector('#btnRepLine').classList.contains('on'), b = document.querySelector('#btnRepLesson').classList.contains('on');
  return player.repeat === (l ? 'line' : b ? 'one' : 'all') })()`), await ev(`player.repeat`));
// persist across reload
await ev(`P.setRepeat('one')`); await click('btnRepLine'); await ev(`P.setSpeed(1.25)`);
await nav();
check('Mở lại app: giữ trạng thái Lặp bài + Lặp câu và tốc độ',
  (await tog('btnRepLine')) === 'true|BẬT|true' && (await tog('btnRepLesson')) === 'true|BẬT|true' && (await ev(`player.repeat`)) === 'line'
  && (await ev(`document.querySelector('#selSpeed').selectedOptions[0].textContent`)) === '1.25x');
// speed while playing
await ev(`P.loadLesson('1-03', {autoplay:true})`); await waitFor(`!audio.paused && audio.currentTime > 0.3`);
await ev(`(() => { const s = document.querySelector('#selSpeed'); s.value = '0.75'; s.dispatchEvent(new Event('change')); return true })()`);
await sleep(300);
check('Đổi tốc độ khi đang phát: áp dụng ngay, không dừng, không đổi câu lặp', (await ev(`audio.playbackRate`)) === 0.75 && !(await ev(`audio.paused`)) && (await ev(`player.repeat`)) === 'line');
await ev(`P.pause(); P.setSpeed(1); P.setRepeat('all'); true`);
check('Về mặc định: cả hai nút TẮT', (await tog('btnRepLine')) === 'false|TẮT|false' && (await tog('btnRepLesson')) === 'false|TẮT|false');
// layout on small phones
for (const [w, h] of [[320, 640], [390, 844]]) {
  await viewport(w, h); await nav(); await ev(`P.loadLesson('1-03', {}); A.showPlayer && A.showPlayer(); true`); await sleep(500);
  const r = JSON.parse(await ev(`JSON.stringify(['btnRepLesson','btnRepLine','selSpeed'].map(id => { const e = id === 'selSpeed' ? document.querySelector('#selSpeed').closest('.tog') : document.querySelector('#' + id); const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), Math.round(b.width), Math.round(b.height), Math.round(b.bottom)] }))`));
  const sw = await ev(`document.documentElement.scrollWidth`);
  const ok = sw <= w && r.every(([l, rt, wd, ht, bt]) => l >= 0 && rt <= w && wd >= 80 && ht >= 40 && bt <= h) && r[0][1] <= r[1][0] && r[1][1] <= r[2][0];
  check(`Màn ${w}px: 3 nút không tràn, không chồng nhau, mỗi nút ≥ 80×40px`, ok, `scrollWidth=${sw} ${JSON.stringify(r)}`);
  await shot(`08-controls-${w}`);
}
await viewport(390, 844);

section('B10. Vùng IT');
await nav();
const tabs = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('#areaTabs button')].map(b => b.dataset.a))`));
const tabsVisible = await ev(`!document.querySelector('#areaTabs').classList.contains('hidden')`);
check('Có tab vùng General và IT', tabsVisible && tabs.includes('general') && tabs.includes('it'), tabs.join(','));
await ev(`document.querySelector('#areaTabs button[data-a="it"]').click(); true`);
await sleep(300);
const itGroups = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('#levelTabs button')].map(b => b.dataset.g))`));
const itCat = cat.lessons.filter((l) => l.area === 'it');
const nonEmpty = [...new Set(itCat.map((l) => l.group))];
check('Chỉ hiện nhóm IT có bài', itGroups.length === nonEmpty.length && itGroups.every((g) => nonEmpty.includes(g)), itGroups.join(','));
let shown = 0;
for (const g of itGroups) {
  await ev(`document.querySelector('#levelTabs button[data-g="${g}"]').click(); true`); await sleep(150);
  shown += await ev(`document.querySelectorAll('#lessonList li').length`);
}
check(`Liệt kê đủ ${itCat.length} bài IT`, shown === itCat.length, `hiện ${shown}`);
await shot('06-home-it');
const itId = itCat[0].id;
await ev(`document.querySelector('#levelTabs button[data-g="${itCat[0].group}"]').click(); true`); await sleep(150);
await ev(`document.querySelector('#lessonList li[data-id="${itId}"]').click(); true`);
const itPlays = await waitFor(`player.id === '${itId}' && !audio.paused && audio.currentTime > 0.5`, 10000);
check(`Phát bài IT ${itId}`, itPlays, await ev(`audio.currentSrc.split('/').pop()`));
const whoOk = await ev(`[...document.querySelectorAll('#transcript .who')].filter(e => e.textContent.trim()).length === player.data.lines.length`);
check('Transcript bài IT hiện tên người nói ở mỗi câu', whoOk);
const lic = await ev(`player.data.license && player.data.license.audio || ''`);
check('Giấy phép audio bài IT ghi Kokoro, tách khỏi giấy phép text', /Kokoro-82M/.test(lic) && (await ev(`player.data.license.text`)) === 'CC BY 4.0', lic.slice(0, 60));
await ev(`document.querySelector('#btnNextLine').click(); true`); await sleep(400);
check('Chuyển câu trong bài IT', await ev(`player.line === 1`));
await shot('07-player-it');
await ev(`P.pause(); true`);
// the 60 original General lessons were re-voiced with Kokoro: no edge-tts audio is left
await ev(`P.loadLesson('1-01')`);
check('Bài cũ 1-01: audio Kokoro, không còn giấy phép edge-tts', await ev(`/Kokoro-82M/.test(player.data.license.audio) && !/edge/i.test(player.data.license.audio)`), await ev(`player.data.license.audio.slice(0, 60)`));
await ev(`document.querySelector('#areaTabs button[data-a="general"]') ? (A.showHome && A.showHome(), true) : true`);
section('B12. Bị ngắt khi đang phát (thông báo / cuộc gọi — giả lập bằng pause không do người dùng)');
await nav();
await ev(`P.loadLesson('1-05', {autoplay:true})`); await waitFor(`!audio.paused && audio.currentTime > 0.3`);
await ev(`audio.pause(); true`);   // what the browser does when the OS takes audio focus
check('Hệ thống tự dừng: app nhận là bị ngắt', await ev(`player.interrupted === true && audio.paused`));
check('Bị ngắt: tự phát tiếp, đúng bài', await waitFor(`!audio.paused && player.id === '1-05'`, 4000) && await waitFor(`player.interrupted === false`, 1000));
check('Nhật ký ghi lần bị ngắt và lần tự phát tiếp', await ev(`logHas(/bị ngắt/)`) && await ev(`logHas(/tự phát tiếp sau khi bị ngắt/)`));
await ev(`document.querySelector('#btnPlay').click(); true`); await sleep(3500);
check('Người dùng bấm dừng: đứng yên, không tự phát lại', await ev(`audio.paused && !player.interrupted`));
await ev(`P.togglePlay()`); await waitFor(`!audio.paused`);
await ev(`A.player && __app.P.mediaHandlers.pause(); true`); await sleep(3500);
check('Dừng từ tai nghe / màn hình khóa: đứng yên', await ev(`audio.paused && !player.interrupted`));
await ev(`P.togglePlay()`); await waitFor(`!audio.paused`);
await ev(`navigator.mediaDevices.dispatchEvent(new Event('devicechange')); audio.pause(); true`); await sleep(3500);
check('Rút tai nghe (đổi thiết bị âm thanh) rồi bị dừng: không tự phát ra loa', await ev(`audio.paused && !player.interrupted`));
await ev(`P.togglePlay()`); await waitFor(`!audio.paused`);
await ev(`audio.pause(); true`); await sleep(300); await ev(`P.pause(); true`); await sleep(3500);
check('Đang chờ phát tiếp mà người dùng bấm dừng: hủy tự phát', await ev(`audio.paused && !player.interrupted`));
await ev(`P.loadLesson('1-06', {autoplay:true})`); await waitFor(`!audio.paused && player.id === '1-06'`);
await ev(`P.stepLesson(1)`); await sleep(2500);
check('Chuyển bài khi đang phát: không bị coi là bị ngắt', await ev(`!audio.paused && player.id === '1-07' && !player.interrupted`));
await ev(`P.pause(); true`);

section('B13. Nút loa phát âm từ vựng');
await nav();
await ev(`window.V = null; import('./js/vocab-audio.js').then(m => { window.V = m; return true })`);
await ev(`P.loadLesson('2-01', {}); A.showPlayer && A.showPlayer(); document.querySelector('#vocabBox').open = true; true`); await sleep(500);
check('Mỗi mục từ vựng có nút loa', await ev(`document.querySelectorAll('#vocab .say').length === player.data.vocab.length && player.data.vocab.length > 0`),
  await ev(`document.querySelectorAll('#vocab .say').length + '/' + player.data.vocab.length`));
const wi = await ev(`player.data.vocab.findIndex(v => !/ /.test(v.w))`), pi = await ev(`player.data.vocab.findIndex(v => / /.test(v.w))`);
const sayBtn = (i) => `document.querySelectorAll('#vocab .say')[${i}]`;
await ev(`${sayBtn(wi)}.click(); true`);
check('Bấm loa từ đơn: phát đúng file, nút hiện đang phát', await waitFor(`!V.clip.paused && ${sayBtn(wi)}.classList.contains('playing')`, 4000)
  && await ev(`V.vocabUrl(player.data.vocab[${wi}].w).then(u => V.clip.src.endsWith('/' + u))`), await ev(`player.data.vocab[${wi}].w`));
check('Phát xong: nút về trạng thái thường', await waitFor(`V.clip.ended && !${sayBtn(wi)}.classList.contains('playing')`, 6000));
await ev(`${sayBtn(wi)}.click(); true`);
check('Bấm lại: phát lại từ đầu', await waitFor(`!V.clip.paused && V.clip.currentTime < 1.5`, 4000));
await ev(`${sayBtn(pi)}.click(); true`);
check('Bấm loa cụm từ: phát cụm từ, mục cũ tắt trạng thái', await waitFor(`!V.clip.paused && ${sayBtn(pi)}.classList.contains('playing')`, 4000)
  && !(await ev(`${sayBtn(wi)}.classList.contains('playing')`)), await ev(`player.data.vocab[${pi}].w`));
await ev(`[0,1,2,3].forEach(i => document.querySelectorAll('#vocab .say')[i].click()); true`);
await waitFor(`!V.clip.paused`, 4000);
check('Bấm nhanh nhiều mục: chỉ mục cuối phát, không chồng tiếng',
  await ev(`(async () => [...document.querySelectorAll('#vocab .say')].filter(b => b.classList.contains('playing')).length === 1
    && document.querySelectorAll('#vocab .say')[3].classList.contains('playing')
    && V.clip.src.endsWith('/' + await V.vocabUrl(player.data.vocab[3].w)))()`));
await waitFor(`V.clip.ended`, 6000);
// main player untouched
await ev(`P.setRepeat('line'); P.setSpeed(0.75); P.playLine(1); true`); await waitFor(`!audio.paused`);
await ev(`${sayBtn(wi)}.click(); true`); await sleep(1200);
check('Đang phát bài: bấm loa không dừng bài, không đổi Lặp câu / tốc độ',
  await ev(`!audio.paused && player.id === '2-01' && player.repeat === 'line' && audio.playbackRate === 0.75`));
await ev(`P.pause(); true`); await ev(`${sayBtn(pi)}.click(); true`); await sleep(2500);
check('Dừng bài rồi nghe từ vựng: bài vẫn dừng, không tự phát lại', await ev(`audio.paused && !player.interrupted`));
await ev(`P.setRepeat('all'); P.setSpeed(1); true`);
await ev(`V.sayWord('zz not a vocabulary item', ${sayBtn(0)}); true`); await sleep(1500);
check('Mục chưa có âm thanh: báo lỗi nhẹ, nút không bị kẹt', await ev(`!${sayBtn(0)}.classList.contains('playing')`) && await ev(`!document.querySelector('#toast').classList.contains('hidden')`),
  await ev(`document.querySelector('#toast').textContent`));
// offline: downloading a lesson also stores its pronunciation clips
await ev(`import('./js/offline.js').then(o => o.download([__app.content.byId.get('2-02')]))`);
check('Tải bài: lưu luôn âm thanh từ vựng để nghe offline', await ev(`(async () => {
  const c = await caches.open('vocab-v1'), d = __app.offline.records.get('2-02').data;
  for (const v of d.vocab) if (!(await c.match(new URL(await V.vocabUrl(v.w), location.href).href))) return false;
  return d.vocab.length > 0 })()`));
await ev(`(() => { document.querySelector('#toast').classList.add('hidden'); const b = document.querySelector('#vocab .say'); b.scrollIntoView({ block: 'center' }); b.classList.add('playing'); return true })()`);
await sleep(300);
await shot('09-vocab-say');

check('Không có lỗi JavaScript (toàn bộ)', errors.length === 0, errors.slice(0, 3).join(' | '));

/* ---------------- report ---------------- */
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 1));
const tests = results.filter((r) => !r.section);
const failed = tests.filter((r) => !r.ok).length;
console.log(`\n${tests.length - failed}/${tests.length} passed`);
ws.close(); proc.kill(); await stopServer(); process.exit(failed ? 1 : 0);
