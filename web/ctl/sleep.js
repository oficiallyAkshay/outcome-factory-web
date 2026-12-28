// The hidden window sleeps. The Mac app says when its window is minimized, fully covered or on another Space (window.of.hidden),
// and only while its `window.sleeps` setting is on (it ships off). Asleep, the page reads nothing from the engine and draws nothing;
// on its return it reads once and draws once. Nothing on the page is rebuilt, so the page, its scroll place, its open boxes and a typed
// draft are as they were. A recording, an upload or a message being sent keeps it awake until it ends. The menu bar and the notices
// are the app's own reads (mac/monitor.swift), so they go on. A window only partly covered is not hidden: the app says nothing.
import { S, asleep, setAsleep } from '../core/store.js';
import { uploading } from './attach.js';
import { load, heldGap, loadRunning } from './load.js';
import { authedFetch, base, get } from '../core/api.js';

const RECHECK_MS = 1000; // while hidden and busy: how often the page looks whether the work has ended
let hidden = false, recheck = null, mark = null;

// What a return must find as it was left: the page, its place, the open boxes and every typed draft.
const place = () => JSON.stringify([S.r, S.draft, S.noteOpen]);
// One reading for each hide and show, sent to the engine's sleep trial: ok only when no read left the window while hidden and the page, place and draft are the same.
export const reading = m => ({ ok: get.reads === m.reads && place() === m.place, reads: get.reads - m.reads, same: place() === m.place });
const report = r => { try { Promise.resolve(authedFetch(`${base()}/api/trials/sleep/readings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) })).catch(() => {}); } catch { /* the reading is lost, the window goes on */ } };

// Work that must not stop: a voice note or dictation, an upload, an answer, a note or a new outcome on its way, or a full read still running
// (it ends by changing the page, so a hide in the middle of it would wake to a different page, place or draft).
export const busy = () => !!(loadRunning() || S.voice || S.dict?.state === 'on' || uploading() || S.sending || S.busy || S.note?.state === 'busy' || S.redo?.state === 'busy');

export function setHidden(h, { read = load, timers = globalThis } = {}) {
  hidden = !!h;
  timers.clearTimeout(recheck); recheck = null;
  if (!hidden) {
    if (!asleep()) return null;
    const r = mark && reading(mark); mark = null;
    setAsleep(false); // a draw asked for while asleep runs now
    heldGap(); // rows sent while it slept were not applied: the tickets are read in full on return
    const p = read(); // the one read on return
    if (r) Promise.resolve(p).catch(() => {}).then(() => report(r)); // sent after the read, so it never makes that read stale
    return p;
  }
  if (asleep()) return null;
  if (busy()) { recheck = timers.setTimeout(() => setHidden(hidden, { read, timers }), RECHECK_MS); return null; }
  mark = { reads: get.reads, place: place() };
  setAsleep(true);
  return null;
}
