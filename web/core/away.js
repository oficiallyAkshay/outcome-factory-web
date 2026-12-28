// An engine that goes away and comes back while the window stays open. The window keeps its page, its place and its drafts (it draws
// from what it holds), and asks a refused read again; this file only watches the span and says it once, as one `restart` row:
//   { kind: 'restart', what: 'update' | 'restart' | 'crash', ms: the slowest read in the span, ok }
// `ok` is true only when no read gave up, the page was not reloaded (a reload loses the span, so no row is made) and the window caught up.
// `what`: update when the app was updating, restart when the engine was away less than TIMES_CRASH_MS, else crash.
import { record, now } from './times.js';
import { TIMES_CRASH_MS } from './timing.js';
import { setAway, isAway } from './awayflag.js';

let ep = null;
let updating = false; // the app is downloading, installing or restarting for an update
export const resetAway = () => { ep = null; updating = false; setAway(false); };
// A read was refused (no answer, 502, 503, 504): the span opens at the first one.
export function refused() { setAway(true); ep ??= { t0: now(), slowest: 0, failed: 0, back: false, update: updating }; }
// A read ended after `ms`, from its first ask: it answered (ok) or it gave up. Only reads in a span count.
export function settled(ok, ms) {
  if (!ep) return;
  ep.slowest = Math.max(ep.slowest, Math.round(ms));
  if (ok) ep.back = true; else ep.failed++;
}
// True while the engine is away: a read waiting then is not a timeout (core/times.js), the span's one row tells it.
export { isAway };
export function noteUpdate(on = true) { updating = on; if (ep && on) ep.update = true; }
// The window read what changed after the engine came back: the span ends and its row is written, once.
export function caughtUp() {
  const e = ep;
  if (!e?.back) return;
  ep = null; setAway(false);
  const what = e.update ? 'update' : now() - e.t0 >= TIMES_CRASH_MS ? 'crash' : 'restart';
  record('restart', what, e.slowest, e.failed === 0);
}
