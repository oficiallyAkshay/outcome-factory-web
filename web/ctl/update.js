// The update window: the Mac app calls window.ofUpdate(state) as an update is found, downloads, installs and is done
// (mac/update.swift). The page keeps the state in S.upd, reads what changed from the notes feed once per version, and sends
// Install now back as the app's installUpdate action. Later and Hide close the window: the app goes on by itself. Once the
// update is installed, the app counts down to its restart (restarting): Later asks it to start the countdown again
// (laterUpdate), Restart now restarts at once (restartUpdate), Always update automatically restarts at once and every later
// update with no prompt (alwaysUpdate), and a closed countdown shows again in its last minute. While What's new shows, the
// window is docked beside it (views/update.js) and takes no focus or keys, so the new features stay readable.
import { S, invalidate } from '../core/store.js';
import { register } from '../core/dispatch.js';
import { optional } from '../core/api.js';
import { noteUpdate } from '../core/away.js';
import { send, TYPES } from '../core/bridge.js';
import { focusAfterDraw } from '../core/mount.js';
import { readUpdate, updateNotes } from '../model/update.js';

const NOTE_PHASES = new Set(['available', 'done']);

async function readNotes(u) {
  const key = `${u.from}>${u.version}`;
  if (S.updNotes?.key === key) return;
  S.updNotes = { key, lines: undefined };
  let lines = [];
  try { const feed = await optional(u.from ? `notes?since=${encodeURIComponent(u.from)}` : 'notes'); lines = updateNotes(feed?.entries, { from: u.from, to: u.version }); } catch { /* no notes: the window says only the version */ }
  if (S.updNotes?.key !== key) return;
  S.updNotes = { key, lines };
  invalidate('bar');
}

const LAST_MINUTE = 60;
const runs = p => p === 'downloading' || p === 'installing' || p === 'restarting';

// The app's call. A window the person hid stays hidden while the update runs, and comes back when it ends or a minute
// before the restart.
export function showUpdate(state) {
  const u = readUpdate(state);
  if (!u) return;
  const hidden = runs(u.phase) && !!S.upd?.hidden && runs(S.upd.phase) && !(u.phase === 'restarting' && u.seconds <= LAST_MINUTE);
  const fresh = !S.upd || S.upd.hidden || S.upd.phase !== u.phase;
  S.upd = { ...u, hidden };
  noteUpdate(runs(u.phase)); // an engine that goes away now went for the update (core/away.js)
  if (NOTE_PHASES.has(u.phase)) readNotes(u);
  invalidate('bar');
  if (fresh && !hidden && !S.wn) focusAfterDraw(() => globalThis.document?.querySelector('[data-upd-main]'));
}
export function installUpdateBridge() { globalThis.ofUpdate = showUpdate; }

export function closeUpdate() {
  if (!S.upd) return;
  S.upd = runs(S.upd.phase) ? { ...S.upd, hidden: true } : null;
  invalidate('bar');
}

register('upd', ({ args }) => {
  const [what] = args;
  if (what === 'install') { send(TYPES.appOp, { op: 'installUpdate' }); return; }
  if (what === 'restart') { send(TYPES.appOp, { op: 'restartUpdate' }); return; }
  if (what === 'always') { send(TYPES.appOp, { op: 'alwaysUpdate' }); return; } // restarts now, and every later update with no prompt
  if (what === 'later' && S.upd?.phase === 'restarting') send(TYPES.appOp, { op: 'laterUpdate' });
  closeUpdate(); // later, hide, close
});

// Esc closes the window, as Later or Hide. True when it took the key.
export function updateKey(e) {
  if (!S.upd || S.upd.hidden) return false;
  if (e.key === 'Escape') { closeUpdate(); return true; }
  return false;
}
