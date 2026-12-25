// The hidden window sleeps. The Mac app says when its window is minimized, fully covered or on another Space (window.of.hidden),
// and only while its `window.sleeps` setting is on (it ships off). Asleep, the page reads nothing from the engine and draws nothing;
// on its return it reads once and draws once. Nothing on the page is rebuilt, so the page, its scroll place, its open boxes and a typed
// draft are as they were. A recording, an upload or a message being sent keeps it awake until it ends. The menu bar and the notices
// are the app's own reads (mac/monitor.swift), so they go on. A window only partly covered is not hidden: the app says nothing.
import { S, asleep, setAsleep } from '../core/store.js';
import { uploading } from './attach.js';
import { load, heldGap } from './load.js';

const RECHECK_MS = 1000; // while hidden and busy: how often the page looks whether the work has ended
let hidden = false, recheck = null;

// Work that must not stop: a voice note or dictation, an upload, an answer, a note or a new outcome on its way.
export const busy = () => !!(S.voice || S.dict?.state === 'on' || uploading() || S.sending || S.busy || S.note?.state === 'busy' || S.redo?.state === 'busy');

export function setHidden(h, { read = load, timers = globalThis } = {}) {
  hidden = !!h;
  timers.clearTimeout(recheck); recheck = null;
  if (!hidden) {
    if (!asleep()) return null;
    setAsleep(false); // a draw asked for while asleep runs now
    heldGap(); // rows sent while it slept were not applied: the tickets are read in full on return
    return read(); // the one read on return
  }
  if (asleep()) return null;
  if (busy()) { recheck = timers.setTimeout(() => setHidden(hidden, { read, timers }), RECHECK_MS); return null; }
  setAsleep(true);
  return null;
}
