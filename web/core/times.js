// What the person feels, timed and sent to the engine (POST window-times, about once a minute): each read, each save and each click
// that draws a page. The rows wait in the window's own storage while the engine is away, so a freeze is never lost.
// The engine's file holds only these rows, from POST window-times: the app writes none of its own.
// A row: { at, kind: read | poll | save | restart | draw, ms, jobs, ok, what } and no other field. `what` is the route with its ids as {id}, or a page name
// with no space (`page/home`, `graph/first-card`): the engine refuses a `what` that holds a space after anything but a method;
// `jobs` is the number of jobs running when the call or click was made. No ticket id, text or name is ever kept.
import { TIMES_SEND_MS, TIMES_READ_LIMIT_MS, TIMES_STOPPED_MS, TIMES_CLICK_STALE_MS, TIMES_CLICK_IDLE_MS } from './timing.js';
import { isAway } from './awayflag.js';
import { KEYS, local, kept, set, remove } from './persist.js';

const KEEP_ROWS = 500; // the window keeps this many unsent rows
// Over the limit, reads and polls go first (the oldest first): a page change makes hundreds of reads, and they must never push out the
// few saves and clicks between two sends. Only when no read is left does the oldest row of any kind go.
const trim = rows => {
  let over = rows.length - KEEP_ROWS;
  if (over <= 0) return rows;
  const out = [];
  for (const r of rows) { if (over > 0 && (r.kind === 'read' || r.kind === 'poll')) over--; else out.push(r); }
  return over > 0 ? out.slice(over) : out;
};

// The same trim, done on the list itself: a full list takes one row at each call, and a copy of 500 rows for each call is memory the window never gives back soon.
const trimIn = rows => {
  let over = rows.length - KEEP_ROWS, w = 0;
  for (let i = 0; i < rows.length; i++) { const r = rows[i]; if (over > 0 && (r.kind === 'read' || r.kind === 'poll')) over--; else rows[w++] = r; }
  rows.length = w;
  if (over > 0) rows.splice(0, over);
};

// The routes of the window that are NOT timed, in one list: they are slow by nature (a planner or chat answer, an install, a sign-in, a read that
// must ask GitHub or another service) and would only fill the count. `METHOD path`, a * is one path part, a query is ignored.
// tests/times.test.mjs fails when a route the window calls is neither timed nor here, or one here is no route of the window.
export const LEFT_OUT = [
  'POST planner', 'POST outcomes/*/chat', // the planner and the chat agents (installs and sign-ins are the Mac app's, not the window's)
  'GET tickets/*/ci', // asks GitHub
  'POST tickets/*/lines/*/check', 'PUT tickets/*/lines/*/proof', // runs the line's command or reads another service
  'POST tickets/*/preview', 'DELETE tickets/*/preview', // starts a site preview
  'POST tickets/*/signin-look', // the engine looks at a site
  'GET push', 'POST push/subscriptions', 'DELETE push/subscriptions', 'POST push/test', // the phone's push service
  'POST events', 'POST window-times', // the window's own reports
];
const pattern = p => new RegExp(`^${p.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+')}$`);
const OUT = LEFT_OUT.map(k => { const [m, p] = k.split(' '); return { m, re: pattern(p) }; });
const clean = path => path.split('?')[0].replace(/^\/?(api\/)?/, '');
export const leftOut = (method, path) => OUT.some(o => o.m === method && o.re.test(clean(path)));
// The route as the row names it: ids as {id}.
export const routeOf = (method, path) => `${method} ${clean(path).replace(/^(tickets|outcomes|lessons|lanes|streams|reports|roles|integrations)\/(?!order$)[^/]+/, '$1/{id}/').replace(/\/\/+/g, '/').replace(/\/$/, '').replace(/\/lines\/[^/]+/, '/lines/{id}').replace(/\/layout\/[^/]+\/[^/]+$/, '/layout/{id}/{id}')}`;

// Hidden means asleep. In the Mac app the page's own visibility says 'hidden' for a window the app draws offscreen, which dropped every save and click
// row; there the app's own word (ctl/sleep.js, `asleep`) is the one that counts. A browser tab has only its visibility.
export const hiddenNow = ({ app, sleeping, visibility }) => (app ? !!sleeping : visibility === 'hidden');
const isHidden = () => hiddenNow({ app: !!globalThis.webkit?.messageHandlers?.of, sleeping: env.asleep(), visibility: globalThis.document?.visibilityState });
const realTimeout = globalThis.setTimeout.bind(globalThis); // kept at load: a page or a test that swaps the clock's timers never sees this one
let env = { asleep: () => false, jobs: () => 0, version: () => 0, now: () => globalThis.performance?.now?.() ?? Date.now(), wall: () => new Date().getTime(), store: () => local(), hidden: () => isHidden(), raf: f => (globalThis.requestAnimationFrame ?? (g => setTimeout(g, 16)))(f), after: (f, ms) => realTimeout(f, ms), pause: ms => new Promise(r => realTimeout(r, ms)) };
export const configureTimes = (o = {}) => { env = { ...env, ...o }; };
// The rows are parsed from the store once and written back in one write for a burst of calls: a page change makes hundreds of reads,
// and parsing and writing the whole list for each of them was most of the time a click took on a big board.
let last = null, pendingRows = null, flushing = false, memoryRows = null; // memoryRows: the rows kept here when the store refuses them // last: { raw, rows } as the store holds them; pendingRows: rows not yet written
const load = () => {
  if (pendingRows) return pendingRows;
  const raw = kept(KEYS.windowTimes, env.store());
  if (memoryRows && raw === null) return memoryRows;
  if (last && last.raw === raw) return last.rows;
  let r = []; try { r = JSON.parse(raw ?? 'null'); } catch { /* a broken value is no rows */ }
  r = Array.isArray(r) ? r : [];
  last = { raw, rows: r };
  return r;
};
const save = rows => { // storage full or off: the rows stay in the window's memory until sent, the page is never hurt
  pendingRows = null; // what is written is the whole list: an older copy waiting to be written must never come back over it, or a row sent once is sent again
  const kept_ = trim(rows), raw = JSON.stringify(kept_);
  if (set(KEYS.windowTimes, raw, env.store())) { last = { raw, rows: kept_ }; memoryRows = null; } else memoryRows = kept_.length ? kept_ : null;
};
const flushRows = () => { flushing = false; const rows = pendingRows; pendingRows = null; if (rows) save(rows); };
export const heldRows = () => { flushRows(); return load(); };
export const clearRows = () => { pendingRows = null; last = null; memoryRows = null; remove(KEYS.windowTimes, env.store()); };

export const now = () => env.now();
export const pause = ms => env.pause(ms); // the wait between two asks of a refused read; a test moves its clock here
const jobsNow = () => { try { const n = Math.round(env.jobs()); return n > 0 ? n : 0; } catch { return 0; } }; // a count that cannot be read is 0: timing never throws into a click
export function record(kind, what, ms, ok, jobs = jobsNow()) {
  if (!Number.isFinite(ms)) return;
  const at = env.wall();
  // The pending list is the window's own copy: a row is pushed on it, never the whole list copied for each call (a page change makes hundreds of calls).
  if (!pendingRows) pendingRows = load().slice();
  // One restart is one row: the same restart seen twice (two listeners, a second window on the same storage) is written once.
  if (kind === 'restart' && pendingRows.some(r => r.kind === 'restart' && r.at === at && r.ms === Math.round(ms) && r.what === what)) return;
  pendingRows.push({ at, kind, ms: Math.round(ms), jobs, ok: !!ok, what });
  if (pendingRows.length > KEEP_ROWS) trimIn(pendingRows);
  if (!flushing) { flushing = true; env.after(flushRows, 250)?.unref?.(); }
}

// ---- A read or a save: from the ask to the full answer ------------------------------------------------------------
const pending = new Set(); // (a read the page stopped by a page change aborts its fetch: AbortError below)
// Start timing one call. `done(outcome)` ends it: { ok } or { error } (a thrown error, with `status` when the engine answered). Returns done.
export function timeCall(method, path, { poll = false, since } = {}) {
  if (leftOut(method, path)) return () => {};
  // `since`: a save sent again after the engine was away keeps the time of the click, so its row is the whole wait to the confirmation
  const route = routeOf(method, path), t0 = since ?? env.now(), hidden0 = env.hidden(), jobs0 = jobsNow();
  const c = { settled: false, t0 };
  // A save the engine could not take while it was away is still a save (held, kept or put back): only the window's span (core/away.js) writes a restart row.
  const kindOf = () => (method === 'GET' ? (poll ? 'poll' : 'read') : 'save');
  const finish = (ok, ms = env.now() - t0) => {
    if (c.settled) return; c.settled = true; pending.delete(c); clearTimeout(c.timer);
    if (!hidden0 && (method !== 'GET' || !env.hidden())) record(kindOf(), route, ms, ok, jobs0); // a time taken while the window is hidden is never sent; a save made awake still counts when the window falls asleep before the engine confirms it
  };
  c.stop = () => { if (env.now() - t0 >= TIMES_STOPPED_MS) finish(false); else { c.settled = true; pending.delete(c); clearTimeout(c.timer); } };
  // A read that waits while the engine is away is no timeout: the window holds its page and the span's restart row says how long it took.
  const watch = () => { c.timer = env.after(() => { if (method === 'GET' && isAway()) watch(); else finish(false, TIMES_READ_LIMIT_MS); }, TIMES_READ_LIMIT_MS); c.timer?.unref?.(); };
  watch();
  pending.add(c);
  return ({ error, status } = {}) => {
    if (!error) return finish(true); // a read that rightly says no (a not found) is the engine answering; a save the engine refuses is not saved: ok false
    if (error.name === 'AbortError') return c.stop(); // stopped by a page change
    const ms = env.now() - t0;
    if (status == null) return finish(false, ms); // never answered: a read that fails is ok false; a save is a save row, whether the engine was gone, restarting or hung
    return finish(method === 'GET' && status < 500, ms); // a 5xx read is a failed read
  };
}
// ---- A click that draws a page: from the click to the first full frame -------------------------------------------
let click = null;
// A click that asks for no draw by TIMES_CLICK_IDLE_MS (the page state did not move) changes no page: its timing is dropped, so a later
// draw (a stream refresh) is never timed from it. The wait is counted from the end of the click's own work: a handler or a busy window
// that takes longer than the wait, with the address change still queued behind it, must not lose the row of a click that draws a page.
// The first look re-arms once; the second is final.
export function clicked() {
  const c = click = { t0: env.now(), hidden: env.hidden(), jobs: jobsNow(), v0: env.version() };
  const look = again => { if (click !== c || env.version() !== c.v0) return; if (again) env.after(() => look(false), TIMES_CLICK_IDLE_MS)?.unref?.(); else click = null; };
  env.after(() => look(true), TIMES_CLICK_IDLE_MS)?.unref?.();
}
// A move of the address with no click (Back, Forward, a typed address) is timed too: it starts a timing only when no click is open.
export function moved() { if (!click || env.now() - click.t0 > TIMES_CLICK_STALE_MS) clicked(); }
// Called by the page draw, in the frame after it wrote the page. The first frame is the one that counts, whatever it holds: a part
// whose data the window does not hold yet shows its place (`placeholder`) and fills in when its read answers, so a click never waits for
// an engine read. `ok` is false only for a page that could not draw its view (`failed`: the full-page error).
export function drawn({ view, placeholder = false, failed = false } = {}) {
  void placeholder; // a place held for a read is a full first frame
  const c = click;
  if (!c) return;
  click = null;
  if (env.now() - c.t0 > TIMES_CLICK_STALE_MS) return;
  env.raf(() => { // the frame after the write is the first one the person sees
    if (!c.hidden && !env.hidden()) record('draw', `page/${view}`, env.now() - c.t0, !failed, c.jobs);
  });
}

// ---- The window's opening: from the start of the page to the first real card on the graph -----------------------------------
// One `draw` row for each start of the window ('graph first card'), recorded the frame after the first real card is on the page. A window
// that is hidden at that frame gives none: the row is about what a person waited for.
let opened = false;
export function firstCard({ view = 'graph' } = {}) {
  if (opened) return; opened = true;
  const ms = env.now();
  env.raf(() => { if (!env.hidden()) record('draw', `${view}/first-card`, ms, true); });
}
export const resetFirstCard = () => { opened = false; }; // a test starts a new window

// ---- Sending ------------------------------------------------------------------------------------------------------
let sending = false;
const BATCH_ROWS = 50; // a post holds this many rows at most: small batches, so a long gap never makes one big post
const KINDS = new Set(['read', 'poll', 'save', 'restart', 'draw']);
const REFUSED = new Set([400, 413, 422]); // the engine read the batch and said no to its rows: one bad row must never hold the rest back
// One row as the engine takes it: exactly at, kind, ms, jobs, ok and what. A row an older window kept in its storage (a `ts` for the time,
// an extra field) is mended; one that cannot be mended is null. The engine refuses a whole batch for one bad row, and a bad row at the head
// of the storage was refused again every minute, so nothing after it ever landed.
export function cleanRow(r) {
  if (!r || typeof r !== 'object') return null;
  const at = Number.isFinite(r.at) ? r.at : r.ts, ms = Math.round(r.ms), jobs = Math.round(r.jobs ?? 0);
  if (!Number.isFinite(at) || !Number.isFinite(ms) || ms < 0 || !KINDS.has(r.kind) || typeof r.what !== 'string' || !r.what) return null;
  const what = r.kind === 'draw' ? r.what.replace(/^page /, 'page/').replace(/^(\w+) first card$/, '$1/first-card') : r.what; // draw names an older window kept had spaces, which the engine refuses
  return { at, kind: r.kind, ms, jobs: jobs > 0 ? jobs : 0, ok: !!r.ok, what };
}
// What the sending has met, for the page and the next break to show: rows the engine refused, and rows never sent for being malformed.
const seen = { refused: 0, malformed: 0, last: null };
export const sendFaults = () => ({ ...seen });
const answer = a => (a && typeof a === 'object' ? a : { ok: !!a });
// `send(rows)` answers true, or false, or { ok, status, reason }. A refused batch (400, 413, 422) is split in halves until the refused row stands
// alone; that row is dropped and counted, the others go. Any other failure (the engine away, a token, a route not there yet) keeps every unsent row.
const SEND_LIMIT_MS = 20000; // an engine that has not answered a batch by now is slow or hung: the rows stay, and the next send is free to go
async function ask(send, batch, limitMs) {
  let timer;
  try { return answer(await Promise.race([send(batch), new Promise(r => { timer = realTimeout(() => r({ ok: false }), limitMs); timer?.unref?.(); })])); } finally { clearTimeout(timer); }
}
async function deliver(batch, send, drop, limitMs) {
  const res = await ask(send, batch, limitMs);
  if (res.ok) { drop(batch); return true; }
  if (!REFUSED.has(res.status)) return false;
  if (batch.length === 1) {
    seen.refused++; seen.last = { status: res.status, reason: res.reason ?? null, what: batch[0].what, kind: batch[0].kind };
    globalThis.console?.warn?.(`window times: the engine refused one row (HTTP ${res.status}${res.reason ? `: ${res.reason}` : ''}); it was dropped: ${batch[0].kind} ${batch[0].what}`);
    drop(batch); return true;
  }
  const mid = batch.length >> 1;
  return (await deliver(batch.slice(0, mid), send, drop, limitMs)) && (await deliver(batch.slice(mid), send, drop, limitMs));
}
// A page change makes hundreds of read rows in a minute, and the engine's file keeps only its last 1000 rows: at 12 jobs they pushed every save
// out in about 90 seconds, so a reader of the file saw reads and polls and no save. A send keeps every save, restart and draw row, and of the
// reads and polls at most READ_ROWS_SENT: the slowest half, and the rest spread evenly over the time they were made.
export const READ_ROWS_SENT = 30;
export function thin(rows, max = READ_ROWS_SENT) {
  const reads = rows.filter(r => r.kind === 'read' || r.kind === 'poll');
  if (reads.length <= max) return rows;
  const keep = new Set(reads.slice().sort((a, b) => b.ms - a.ms).slice(0, max >> 1));
  const rest = reads.filter(r => !keep.has(r)), take = max - keep.size;
  for (let i = 0; i < take; i++) keep.add(rest[Math.floor(((i + 0.5) * rest.length) / take)]);
  return rows.filter(r => (r.kind !== 'read' && r.kind !== 'poll') || keep.has(r));
}
export async function flushTimes(send, { limitMs = SEND_LIMIT_MS } = {}) {
  if (sending) return false;
  flushRows();
  if (!load().length) return true;
  sending = true;
  try {
    const seenRestart = new Set(); // a restart row sent twice (an answer lost, a retry) is one row
    const all = load(), mended = thin(all.map(cleanRow).filter(Boolean)).filter(r => { if (r.kind !== 'restart') return true; const k = `${r.at}|${r.ms}|${r.what}`; if (seenRestart.has(k)) return false; seenRestart.add(k); return true; });
    if (mended.length !== all.length || all.some((r, i) => JSON.stringify(r) !== JSON.stringify(mended[i]))) {
      seen.malformed += all.length - mended.length;
      if (all.length !== mended.length) globalThis.console?.warn?.(`window times: ${all.length - mended.length} malformed row(s) dropped before sending`);
      save(mended);
    }
    // The rows that went are taken out by what they say, never by their count: rows written while the batch was on its way can push the
    // oldest reads out of the list, and a count would then cut the unsent rows behind them, saves among them.
    const drop = batch => {
      const gone = new Map();
      for (const r of batch) { const k = JSON.stringify(r); gone.set(k, (gone.get(k) ?? 0) + 1); }
      save(load().filter(r => { const k = JSON.stringify(r), n = gone.get(k); if (!n) return true; gone.set(k, n - 1); return false; }));
    };
    while (load().length) {
      if (!(await deliver(load().slice(0, BATCH_ROWS), send, drop, limitMs))) return false;
    }
    return true;
  } catch { return false; } finally { sending = false; }
}
export function startTimes(send) {
  const t = setInterval(() => flushTimes(send), TIMES_SEND_MS);
  t?.unref?.();
  // A window that hides or closes sends what it holds at once, so a short visit is not lost. Posting never waits for a draw.
  const away = () => { if (env.hidden()) flushTimes(send); };
  globalThis.document?.addEventListener?.('visibilitychange', away);
  globalThis.addEventListener?.('pagehide', () => flushTimes(send));
  return t;
}
