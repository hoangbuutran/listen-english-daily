// Playback log for real-device background tests (lock screen, Bluetooth, auto-next).
// Kept in memory for display and persisted to IndexedDB.
import { db } from './db.js';
import { store } from './store.js';

const MAX = 500;
let buf = [];
let ctx = () => '';            // returns " · lessonId câu N" for the current position
const listeners = [];

export function setLogContext(fn) { ctx = fn; }
export function onLog(fn) { listeners.push(fn); }
export const logEntries = () => buf;

export async function initLog() {
  // move the v2 log (localStorage) into IndexedDB once
  const legacy = store.get('log', null);
  if (Array.isArray(legacy) && legacy.length) {
    await db.putMany('log', legacy.map((text) => ({ text, at: 0 }))).catch(() => {});
    store.set('migrated.log.v2', legacy.length); store.del('log');
  }
  try { buf = (await db.all('log')).map((e) => e.text).concat(buf).slice(-MAX); } catch {}
}

export function log(ev, extra = '') {
  const d = new Date();
  const time = d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) + ' ' + d.toTimeString().slice(0, 8);
  const text = `${time} ${document.hidden ? '[nền]' : '[mở] '} ${ev}${ctx()}${extra ? ' · ' + extra : ''}`;
  buf.push(text);
  if (buf.length > MAX) buf = buf.slice(-MAX);
  db.put('log', { text, at: Date.now() }).then(() => (buf.length % 50 === 0 ? db.trim('log', MAX) : 0)).catch(() => {});
  for (const fn of listeners) fn();
}

export async function clearLog() { buf = []; await db.clear('log').catch(() => {}); for (const fn of listeners) fn(); }
