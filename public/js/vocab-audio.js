// Pronunciation clips for vocabulary items: vocab/<key>.mp3, one per distinct word/phrase, made by
// tools/build.py with Edge TTS. key = first 12 hex chars of sha1("v2|" + text), computed the same way
// on both sides, so lesson data does not need to list the files.
// Independent of the lesson player: it never pauses, resumes or changes the lesson audio, and only
// one clip plays at a time (a new tap stops the previous clip).
import { log } from './log.js';
import { toast } from './util.js';

const FMT = 'v2';
export const clip = new Audio();
clip.preload = 'auto';
let current = null;                 // button of the clip that is playing
const keys = new Map();

const norm = (w) => String(w).split(/\s+/).filter(Boolean).join(' ');

export async function vocabKey(w) {
  const text = norm(w);
  if (!keys.has(text)) {
    const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${FMT}|${text}`));
    keys.set(text, [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12));
  }
  return keys.get(text);
}
export const vocabUrl = async (w) => `vocab/${await vocabKey(w)}.mp3`;

function mark(btn, on) {
  if (!btn) return;
  btn.classList.toggle('playing', on);
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
}
function finish() { mark(current, false); current = null; }

/** Play the clip for word/phrase `w`; `btn` shows the playing state. Tapping again replays it. */
export async function sayWord(w, btn) {
  if (current && current !== btn) mark(current, false);
  current = btn;
  mark(btn, true);
  try {
    const url = await vocabUrl(w);
    if (current !== btn) return;                       // another item was tapped meanwhile
    if (!clip.src.endsWith('/' + url)) clip.src = url;
    else clip.currentTime = 0;
    await clip.play();
  } catch (e) {
    if (e.name === 'AbortError' || current !== btn) return;   // replaced by a newer tap
    finish();
    log('LỖI phát âm từ vựng', `${norm(w)}: ${e.name}`);
    toast(navigator.onLine ? 'Chưa có âm thanh cho mục này' : 'Cần mạng (hoặc tải bài về) để nghe phát âm');
  }
}
export function stopWord() { clip.pause(); finish(); }

clip.addEventListener('ended', finish);

/** Store the clips of a lesson's vocabulary for offline use (service worker caches them on fetch). */
export async function cacheVocab(vocab, signal) {
  for (const v of vocab || []) {
    if (signal?.aborted) return;
    try { await fetch(await vocabUrl(v.w), { signal }); } catch {}
  }
}
