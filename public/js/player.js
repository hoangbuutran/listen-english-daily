// Audio engine: one HTMLAudioElement, one mp3 per lesson, sentence timings from the transcript.
// Moved from v2 app.js with these changes: lessons are addressed by id (not array index),
// lesson data is loaded through offline.resolveLesson (downloaded copy first), the queue is an
// explicit list of ids, sentence boundaries are tracked with requestAnimationFrame while the screen
// is on (timeupdate only fires ~4×/s), and a failed play() is retried once.
import { store } from './store.js';
import { log, setLogContext } from './log.js';
import { content, lessonMeta } from './content.js';
import { resolveLesson, offline } from './offline.js';
import { emitter } from './util.js';

export const REPEAT_MODES = ['all', 'one', 'line', 'off'];
/** 0.5x to 1.5x in 0.05 steps, so a learner can slow down a little (1 → 0.95) or a lot. */
export const SPEEDS = Array.from({ length: 21 }, (_, i) => Math.round((0.5 + i * 0.05) * 100) / 100);
const LINE_END_SLACK = 0.15;      // seconds after t1 before 'repeat sentence' jumps back

const audio = new Audio();
audio.preload = 'auto';
audio.preservesPitch = true; audio.mozPreservesPitch = true; audio.webkitPreservesPitch = true;

export const player = {
  audio,
  events: emitter(),
  id: null, meta: null, data: null, src: null, offlineCopy: false,
  line: -1,
  repeat: store.get('repeat', 'all'),
  speed: SPEEDS.includes(store.get('speed', 1)) ? store.get('speed', 1) : 1,
  restoring: false,
  queue: [],
};
const P = player;
let loadToken = 0;

setLogContext(() => (P.id ? ` · ${P.id}${P.line >= 0 ? ' câu ' + (P.line + 1) : ''}` : ''));

/* ---------- position memory ---------- */
export function savePos() {
  if (!P.id || P.restoring) return;
  const line = Math.max(0, P.line);
  // the sentence text lets a later version of the lesson (lines added or removed) resume at the same sentence
  store.set('pos', { id: P.id, line, t: +audio.currentTime.toFixed(2), en: P.data?.lines[line]?.en });
}
document.addEventListener('visibilitychange', () => {
  savePos();
  log(document.hidden ? 'màn hình tắt / chuyển app' : 'mở lại app', audio.paused ? 'đang dừng' : 'đang phát');
  if (!document.hidden) startRaf();
  if (!document.hidden && P.interrupted && audio.paused) { log('tự phát tiếp sau khi bị ngắt', 'mở lại app'); play('mở lại app', false); }
});
window.addEventListener('pagehide', savePos);

/* ---------- queue ---------- */
/** Default queue: every lesson of the same area, in catalog order (v2 behaviour: level after level). */
export function defaultQueue(id) {
  const area = lessonMeta(id)?.area;
  return content.catalog.lessons.filter((l) => l.area === area).map((l) => l.id);
}
export function setQueue(ids) { P.queue = ids.slice(); }

/* ---------- loading ---------- */
function play(reason, retry = true) {
  const p = audio.play();
  if (p) p.catch((e) => {
    if (e.name === 'AbortError') return;                   // superseded by a newer load
    log('LỖI phát', `${reason || ''} ${e.name}: ${e.message}`);
    if (retry) setTimeout(() => { if (audio.paused) play(reason + ' (thử lại)', false); }, 800);
  });
}
export { play };

/** Load a lesson by id. opts: {autoplay, line, t, queue} */
export async function loadLesson(id, opts = {}) {
  const tok = ++loadToken;
  const r = await resolveLesson(id);
  if (tok !== loadToken) return false;                     // a newer request won
  P.id = id; P.meta = r.meta; P.data = r.data; P.src = r.audio; P.offlineCopy = r.offline;
  if (opts.queue) setQueue(opts.queue);
  if (!P.queue.includes(id)) setQueue(defaultQueue(id));
  const lines = P.data.lines;
  let startLine = Math.min(Math.max(0, opts.line || 0), lines.length - 1);
  if (opts.en && lines[startLine].en !== opts.en) {        // lesson changed since the position was saved
    const j = lines.findIndex((l) => l.en === opts.en);
    if (j >= 0) startLine = j;
  }
  const moved = startLine !== Math.min(Math.max(0, opts.line || 0), lines.length - 1);
  const startT = opts.t != null && !moved ? opts.t : (startLine > 0 ? lines[startLine].t0 : 0);
  P.line = startLine;
  P.restoring = startT > 0;
  cancelResume();
  if (!audio.paused) expectPause = true;                  // changing src pauses the element: not an interruption
  audio.src = r.audio;
  audio.playbackRate = P.speed; audio.defaultPlaybackRate = P.speed;
  if (P.restoring) {
    audio.addEventListener('loadedmetadata', () => {
      if (!P.restoring || tok !== loadToken) return;      // user already jumped elsewhere
      audio.currentTime = startT; P.restoring = false; savePos(); updatePosition();
    }, { once: true });
  }
  if (opts.autoplay) play('tải bài');
  setMediaSession();
  savePos();
  P.events.emit('lesson', { startT, stale: r.stale });
  P.events.emit('line');
  prefetchNext();
  return true;
}

// A downloaded lesson was replaced by a newer version. If it is loaded and paused, switch to the new
// copy now (keeps the transcript matching, and stops the browser from re-buffering the old file).
// If it is playing, the new copy is used the next time the lesson loads.
offline.beforeReplace = async (id) => {
  if (P.id === id && audio.paused) await loadLesson(id, { line: Math.max(0, P.line), en: P.data?.lines[Math.max(0, P.line)]?.en });
};
offline.inUse = () => (audio.currentSrc || null);

function prefetchNext() {
  const i = P.queue.indexOf(P.id);
  const next = P.queue[(i + 1) % P.queue.length];
  if (next && next !== P.id) resolveLesson(next).catch(() => {});   // warms the pack, so auto-next is instant
}

/* ---------- sentences ---------- */
export function lineIndexAt(t) {
  const lines = P.data.lines;
  for (let i = lines.length - 1; i >= 0; i--) if (t >= lines[i].t0 - 0.05) return i;
  return 0;
}
function setLine(i) { if (i !== P.line) { P.line = i; savePos(); P.events.emit('line'); } }

export function playLine(i) {
  const ln = P.data?.lines[i];
  if (!ln) return;
  P.restoring = false;
  audio.currentTime = ln.t0;
  P.line = -1; setLine(i);
  updatePosition();
  play('chọn câu');
}

export function stepLine(d) {
  if (!P.data) return;
  const lines = P.data.lines;
  const i = P.line < 0 ? lineIndexAt(audio.currentTime) : P.line;
  if (d < 0 && audio.currentTime - lines[i].t0 > 1.5 / P.speed) d = 0;   // "previous" mid-sentence = restart it
  const j = i + d;
  if (j >= lines.length) { stepLesson(1); return; }
  playLine(Math.max(0, j));
}

export async function stepLesson(d, reason = 'chuyển bài') {
  if (!P.id) return;
  const q = P.queue.length ? P.queue : defaultQueue(P.id);
  const i = q.indexOf(P.id);
  const next = q[((i < 0 ? 0 : i) + d + q.length) % q.length];
  try {
    await loadLesson(next, { autoplay: true });
    log(reason, `→ ${next}`);
  } catch (e) {
    log('LỖI chuyển bài', `${next}: ${e.message}`);
    P.events.emit('error', e);
  }
}

/** Check the current position against sentence boundaries (repeat-sentence + highlight). */
function tick() {
  if (!P.data || P.restoring) return;
  const t = audio.currentTime;
  if (P.repeat === 'line' && P.line >= 0) {
    const ln = P.data.lines[P.line];
    if (t > ln.t1 + LINE_END_SLACK || t < ln.t0 - 0.5) { audio.currentTime = ln.t0; return; }
  } else {
    setLine(lineIndexAt(t));
  }
}
let rafOn = false;
function startRaf() {
  if (rafOn || document.hidden || audio.paused) return;
  rafOn = true;
  const loop = () => {
    if (document.hidden || audio.paused) { rafOn = false; return; }
    tick(); requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

audio.addEventListener('timeupdate', () => { tick(); P.events.emit('time'); });
audio.addEventListener('ended', () => {
  if (P.repeat === 'line' && P.line >= 0) { playLine(P.line); return; }
  if (P.repeat === 'one') { audio.currentTime = 0; P.line = -1; setLine(0); play('lặp bài'); log('lặp lại bài'); return; }
  if (P.repeat === 'all') { stepLesson(1, 'tự chuyển bài'); return; }
  log('hết bài, dừng');
  P.line = 0;
  store.set('pos', { id: P.id, line: 0, t: 0 });
  P.events.emit('line');
});
audio.addEventListener('play', () => { cancelResume(); P.events.emit('state'); log('phát'); startRaf(); updatePosition(); });
audio.addEventListener('pause', () => {
  P.events.emit('state'); savePos();
  const intended = userPause || expectPause || audio.ended;
  userPause = false; expectPause = false;
  if (audio.ended) return;
  if (intended) { log('dừng'); return; }
  onInterrupted();
});

/* ---------- interruptions (notification sound, call, another app's audio) ----------
   The OS takes audio focus and the browser pauses the element by itself; the browser does not always
   resume it afterwards. A pause we did not ask for is treated as an interruption and playback is
   retried for a while. Exception: a pause right after an audio device change (headphones unplugged,
   Bluetooth disconnected) stays paused, so the lesson does not suddenly play on the loudspeaker. */
let userPause = false, expectPause = false, lastDeviceChange = 0, resumeTimer = 0, resumeTry = 0;
const RESUME_DELAYS = [1500, 3000, 5000, 8000, 12000, 20000, 30000];   // ≈ 80 s in total
try { navigator.mediaDevices?.addEventListener('devicechange', () => { lastDeviceChange = Date.now(); }); } catch {}
function onInterrupted() {
  if (Date.now() - lastDeviceChange < 2500) { log('dừng do đổi thiết bị âm thanh (tai nghe?), không tự phát lại'); return; }
  log('bị ngắt (thông báo / cuộc gọi?), sẽ tự phát tiếp');
  P.interrupted = true; resumeTry = 0; scheduleResume();
}
function scheduleResume() {
  clearTimeout(resumeTimer);
  if (!P.interrupted || resumeTry >= RESUME_DELAYS.length) {
    if (P.interrupted) log('không phát tiếp được sau khi bị ngắt, chờ người dùng');
    P.interrupted = false; return;
  }
  resumeTimer = setTimeout(() => {
    if (!P.interrupted || !audio.paused) return;
    resumeTry++;
    log('tự phát tiếp sau khi bị ngắt', `lần ${resumeTry}`);
    play('tự phát tiếp', false);
    scheduleResume();
  }, RESUME_DELAYS[resumeTry]);
}
function cancelResume() { clearTimeout(resumeTimer); P.interrupted = false; }
/** Pause asked for by the user (button, headset, lock screen): never auto-resumed. */
export function pause(reason = 'người dùng') {
  cancelResume();
  if (audio.paused) return;
  userPause = true; audio.pause();
}
audio.addEventListener('ratechange', updatePosition);
audio.addEventListener('loadedmetadata', updatePosition);
audio.addEventListener('seeked', updatePosition);
audio.addEventListener('stalled', () => log('stalled (chờ dữ liệu)'));
audio.addEventListener('error', () => {
  const code = audio.error ? audio.error.code : '?';
  log('LỖI audio', 'code ' + code + (navigator.onLine ? '' : ' (offline)'));
  P.events.emit('error', new Error('audio'));
});

export function togglePlay() {
  if (!P.id) return;
  if (audio.paused) { cancelResume(); play('nút phát'); } else pause('nút dừng');
}
export function seekTo(t) {
  P.restoring = false;
  audio.currentTime = t;
  P.line = -1; setLine(lineIndexAt(t));
  updatePosition();
}
export function setRepeat(mode) { P.repeat = mode; store.set('repeat', mode); P.events.emit('settings'); }
export function setSpeed(s) {
  P.speed = SPEEDS.includes(s) ? s : 1; store.set('speed', P.speed);
  audio.playbackRate = P.speed; audio.defaultPlaybackRate = P.speed;
  P.events.emit('settings');
}

/* ---------- Media Session (lock screen, notification, Bluetooth headset) ---------- */
function setMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const m = P.meta, area = content.catalog.areas.find((a) => a.id === m.area);
  const group = area?.groups.find((g) => g.id === m.group);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: `${m.title}${m.titleVi ? ' (' + m.titleVi + ')' : ''}`,
    artist: group ? `${group.title}` : '', album: area ? area.title : 'Listen English Daily',
    artwork: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
              { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }],
  });
}
export const mediaHandlers = {
  play: () => { log('lệnh ngoài: play'); play('media key'); },
  pause: () => { log('lệnh ngoài: pause'); pause('media key'); },
  stop: () => { log('lệnh ngoài: stop'); pause('media key'); },
  previoustrack: () => { log('lệnh ngoài: previous'); stepLesson(-1, 'previous (tai nghe/màn khóa)'); },
  nexttrack: () => { log('lệnh ngoài: next'); stepLesson(1, 'next (tai nghe/màn khóa)'); },
  seekbackward: () => { log('lệnh ngoài: tua lùi'); stepLine(-1); },
  seekforward: () => { log('lệnh ngoài: tua tới'); stepLine(1); },
  seekto: (e) => seekTo(e.seekTime),
};
if ('mediaSession' in navigator) {
  for (const [k, fn] of Object.entries(mediaHandlers)) { try { navigator.mediaSession.setActionHandler(k, fn); } catch {} }
}
function updatePosition() {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
  if (!navigator.mediaSession.setPositionState || !isFinite(audio.duration)) return;
  try { navigator.mediaSession.setPositionState({ duration: audio.duration, playbackRate: audio.playbackRate, position: Math.min(audio.currentTime, audio.duration) }); } catch {}
}
