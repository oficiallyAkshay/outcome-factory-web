// Reading the engine: the full read (load), the per-ticket reads (details, checks, why), the live stream's wiring and the
// saved snapshot. The only place that reads the engine for the page, and it changes S and asks for a redraw; it never draws.
import { get, optional, allTickets, noteEngine, base, streamUrl, dataGen } from '../core/api.js';
import { trimReports } from './reports.js';
import { S, invalidate, asleep, pressed, touch } from '../core/store.js';
import { derive } from '../core/model.js';
import { send as toApp, TYPES } from '../core/bridge.js';
import { createLive } from '../core/live.js'; import { watchAway } from '../core/awayflag.js';
import { settleRoute } from '../core/router.js';
import { KEYS, kept, set as keep, remove as unkeep } from '../core/persist.js';
import { RUNNING_DRAW_MS, METRICS_TTL_MS } from '../core/timing.js';
import { slimDetail } from './slim.js'; import { armStartWait, stopStartWait } from './start-wait.js';
import { asCancelled, withLineReads, mergeFresh } from '../model/tickets.js';
import { finished } from '../model/report.js';
import { splitWaits, withOpenQuestions, openQuestion } from '../model/questions.js';
import { snapPack, snapUnpack, snapFits, snapSmall, madeUp } from '../model/status.js';
import { normalizeLanes, inOrder } from '../model/lanes.js';
import { nameStreams } from '../model/words.js';
import { lanesDirty } from '../model/setup.js';
import { viewModel } from '../core/vm.js';
import { deepKids } from '../model/tree.js';
import { holdEdits } from '../model/graph-edit.js';
import { layoutChanged } from './layout.js'; import { notePressRoute } from './pagepress.js';
import { canHold, heldBoard } from '../model/held.js';
import { homeChanged } from './home.js'; import { caughtUp } from '../core/away.js';
import { turnWords } from '../model/home-plan.js';

const enc = encodeURIComponent;
const WRITE_REREAD_MAX = 3; // a full read that a write overtook is read again at most this many times

// ---- The newest request wins (SM1) ----------------------------------------------------------------------------------
// begin(key) numbers a request; the function it returns says whether that request is still the newest for the key.
// A response that is not the newest is dropped, so an older read never overwrites a newer one.
const seqs = new Map();
export function begin(key) { const n = (seqs.get(key) ?? 0) + 1; seqs.set(key, n); return () => seqs.get(key) === n; }

// ---- The connection state ---------------------------------------------------------------------------------------------
export function setLive(state) {
  const was = S.live; S.live = state;
  if (state !== 'loading') stopStartWait();
  invalidate('bar');
  if (was !== state && (S.r.view === 'setup' || was === 'offline' || state === 'offline')) invalidate();
}

// ---- The saved snapshot -----------------------------------------------------------------------------------------------
// The last answer is kept in this browser, so a paused engine still shows every outcome. Written at most once each SNAP_EVERY_MS, never once per read.
const SNAP_EVERY_MS = 30_000; let snapAt = 0, snapTimer = null;
const writeSnap = () => {
  snapTimer = null; snapAt = performance.now();
  const board = { tickets: S.tickets, lanes: S.lanesRaw, next: S.next, runs: S.runs, stats: S.stats };
  // Past the store's size the board keeps only its open work, so a restart draws the last real graph at once; the full read fills in history.
  const small = snapFits(board) ? board : { ...board, tickets: snapSmall(S.tickets) };
  if (snapFits(small)) keep(KEYS.snapshot, snapPack(small, S.lastOk)); else unkeep(KEYS.snapshot);
};
const saveSnap = () => {
  const wait = snapAt + SNAP_EVERY_MS - performance.now();
  if (snapAt === 0 || wait <= 0) { clearTimeout(snapTimer); writeSnap(); return; }
  if (!snapTimer) { snapTimer = setTimeout(writeSnap, wait); snapTimer.unref?.(); }
};
const takeLanes = v => { S.lanesRaw = v; const { legacy, cfg } = normalizeLanes(v); S.lanes = legacy; S.laneCfg = S.lorder ? inOrder(cfg, S.lorder) : cfg; nameStreams(cfg?.lanes); }; // S.lorder: a Home reorder the engine has not kept yet stays drawn
export function restoreSnapshot() {
  const snap = snapUnpack(kept(KEYS.snapshot));
  if (!snap) return false;
  if (madeUp(snap.tickets)) { unkeep(KEYS.snapshot); return false; } // a demo or samples board an older page saved is never the real board
  S.tickets = snap.tickets.map(asCancelled); takeLanes(snap.lanes);
  S.next = snap.next ?? []; S.runs = snap.runs ?? []; S.stats = snap.stats ?? null; S.lastOk = snap.at;
  derive();
  return true;
}

// ---- The full read ----------------------------------------------------------------------------------------------------
let loading = null, loadGen = -1, sig = '', recheckEngine = false, live = null;
// A start with no saved board reads its closed tickets as short rows (the engine's `closed=short`), so the first cards come from a read
// a fraction of the size; the closed history is read in full once the graph is drawn (fillHistory), and a short row is the same card.
let started = false, history_ = false;

// One full read at a time. A caller that arrives while one is running joins it, unless a write happened since that read began: it would
// show the data from before the write (M14), so the caller gets a read that starts after the write.
// A full read is on its way: a window that hides now waits for it (ctl/sleep.js), so the page it finishes is the page it wakes to.
export const loadRunning = () => loading !== null;
export function load() {
  if (asleep()) return Promise.resolve(); // a hidden window asleep reads nothing (ctl/sleep.js); it reads once when it wakes
  if (loading && loadGen === dataGen()) return loading;
  const after = loading ?? Promise.resolve();
  const mine = after.catch(() => {}).then(run);
  const p = mine.finally(() => { if (loading === p) loading = null; });
  loading = p; loadGen = dataGen();
  return p;
}
async function run() {
  clearTimeout(rowsTimer); rowsTimer = null; recent = []; // this read rebuilds the page from the held board
  const seq = board.begin(); // the rows applied before this read began; one applied while it runs may be newer than the read
  // The engine's version: read once, and again after an outage (an upgrade brings routes the page marked missing).
  if (S.engine === undefined || recheckEngine) {
    recheckEngine = false;
    try { S.engine = await optional('version'); noteEngine(S.engine); notePressRoute(); } catch { /* the version stays unknown; the next read asks again */ }
  }
  // An engine without the lane routes answers 404 or 405: the page keeps today's graph and Setup.
  // A write that lands while these are read makes them older than the engine: they are dropped and read again (a few times at most).
  // A whole held board is the ticket list: its rows are not read again. Every other read (lanes, next, runs, stats, questions) is as before.
  let got, kept;
  const firstLight = !started && S.tickets === null && !S.lightRows; started = true; // no saved board: the first read is light
  for (let i = 0; ; i++) {
    const g = dataGen();
    kept = holdsWhole();
    got = await Promise.allSettled([kept ? Promise.resolve([]) : allTickets({ short: S.lightRows || firstLight }), optional('lanes'), get('next'), get('runs?limit=500'), get('stats'), optional('questions?state=open&limit=1000')]);
    if (kept && !board.whole()) continue; // a gap came while the rest was read: the tickets are read in full
    if (g === dataGen() || i >= WRITE_REREAD_MAX) break;
  }
  const [t, l, n, r, st, qs] = got;
  if (t.status === 'rejected' || l.status === 'rejected') {
    const why = t.reason ?? l.reason;
    S.error = why?.status ? (why.reason ? `${why.message}: ${why.reason}` : why.message) : `Outcome Factory does not answer at ${base() || globalThis.location?.origin}. Start it, then try again.`; // a network error has no status
    recheckEngine = true;
    live?.startPolling(); // read again every 5 seconds, as the error page says, even while the live stream is open
    setLive('offline');
    return invalidate();
  }
  if (!kept) S.cut = t.value?.cut === true;
  if (kept) { placeRows(board.rows); fillShort(); } else { board.full(t.value, seq, holding() && (!live || live.connected())); placeRows(t.value); }
  takeLanes(l.value);
  if (!S.ldraft || !lanesDirty(S.ldraft, S.laneCfg)) S.ldraft = null; // an edit in progress stays; a saved or untouched one follows the engine
  S.next = n.status === 'fulfilled' ? n.value : [];
  // A failed read of the runs keeps the last ones and says they are old; it never draws them as none (a running review has no ticket cell).
  if (r.status === 'fulfilled') { S.runs = r.value; S.runsOld = null; } else S.runsOld ??= S.lastOk ?? Date.now();
  syncClock();
  S.stats = st.status === 'fulfilled' ? st.value : null;
  // The engine's open questions: the one truth for which waiting ticket asks you (a waiting ticket may only wait on a merge).
  S.asking = sameSet(S.asking, qs.status === 'fulfilled' && Array.isArray(qs.value) ? qs.value.map(q => q.ticket) : null);
  S.qrows = qs.status === 'fulfilled' && Array.isArray(qs.value) ? qs.value : null;
  S.error = null; S.lastOk = Date.now(); S.readDone = true; // a read has finished: only now may the graph say it is empty
  if (live?.connected()) live.stopPolling(); // the open stream carries the changes again
  if (S.live === 'offline' || S.live === 'loading') setLive(live?.connected() ? 'live' : 'polling');
  derive();
  if (sig === '') invalidate(); // the first read shows the outcomes at once; the details of waiting tickets fill in after
  await loadDetails();
  S.detail = withOpenQuestions(S.detail, S.qrows); caughtUp(); // after an engine was away, the window has what changed (core/away.js)
  // Again: a waiting ticket's entries say whether it asks you or waits on a check. With the engine's open-question list that is settled by the list
  // alone (splitWaits), so the tickets and outcomes of the first derive stand and only the view model is built again: a board of 6,400 tickets
  // built every outcome twice for each read, and the second build was the same answer.
  if (S.asking) touch(); else derive();
  if (S.r.view === 'ticket' || S.r.view === 'graph') settleRoute(); // and a graph address gets its workstream // a ticket page of an outcome that now exists opens on the outcome
  const now = viewModel().key; // the view model's signature: anything that changes what you see
  if (now !== sig) { sig = now; saveSnap(); invalidate(); } else invalidate('bar');
  warmGraph();
  if (firstLight && !kept && S.tickets?.some(t => t.short)) fillHistory(); // nothing to fill when no closed row came short
}

// The closed history after a light first read: every ticket in full, put in place of the short rows. The cards stay where they are (a short row
// has the stage, title, parent and lane a card is placed by), so nothing moves when the rest arrives.
function fillHistory() {
  if (history_) return; history_ = true;
  const t = setTimeout(async () => {
    try {
      const seq = board.begin(), rows = await allTickets({ short: false });
      if (asleep()) return board.gap();
      S.cut = rows.cut === true; board.full(rows, seq, holding() && (!live || live.connected()));
      placeRows(rows); fillShort(); derive(); invalidate();
    } catch { board.gap(); /* the next full read takes the tickets in full */ }
  }, 0);
  t.unref?.();
}

// The graph's first draw is the dearest one: its cards, run order and title text are built cold. Once the board is read, build them
// once, while the window is idle after its first read, so the first click on the graph finds the title text and the code already warm.
let warmed = false;
function warmGraph() {
  if (warmed || !S.tv) return;
  warmed = true;
  const t = setTimeout(() => { try { const vm = viewModel(); void vm.place; void vm.graph; } catch { /* a warm-up never draws or fails a read */ } }, 0);
  t.unref?.();
}

// The engine's rows as the page shows them: a sign write on its way stays (ctl/pause.js), a line keeps its proof read, and so does a
// line or order change on the graph (ctl/graph.js).
function placeRows(raw) {
  const rows = withLineReads(raw.map(x => (S.signs[x.id] ? { ...asCancelled(x), ...S.signs[x.id] } : asCancelled(x))), S.detail, S.tickets ?? []);
  ({ tickets: S.tickets, held: S.gheld } = holdEdits(rows, S.gheld));
}

// ---- The held board (on for an engine that sends moved rows) --------------------------------------------------------------------
// With an engine that sends moved rows (model/held.js), the window reads the tickets in full once and holds them; each
// `ticket` message is applied at once, and the full read after each change stops. The engine's catch-up (every 40 seconds it sends each
// row that differs from its database) puts a missed row right, so the window checks nothing itself. The tickets are read in full again
// at the start, when the engine starts again, when the window wakes, and after a gap (a `board` or `reset` event, a stream that drops or
// opens again): the held board is then not whole. Runs, stats, questions and lanes are read as before. An older engine uses the full read alone.
const board = heldBoard();
const holding = () => canHold(S.engine);
const holdsWhole = () => holding() && board.whole() && (!live || live.connected()) && S.tickets !== null;
export function applyHeld(row) {
  if (asleep()) { board.gap(); return false; } // a sleeping window draws nothing: it reads in full when it wakes
  if (!holding() || !board.apply(row)) return false;
  // The first row of a burst shows at once; the rows that follow wait and show together, one rebuild each rowsGap(), and never while a press is down
  // (a click is being handled: the rebuild would move what is under the pointer). A full read rebuilds from the held board too, so nothing is lost.
  if (rowsTimer || pressed() || burst() >= BURST_ROWS || Date.now() - rebuiltAt < rowsGap() - ROWS_MIN_MS) { rowsTimer ??= startRowsTimer(); return true; }
  rebuildRows();
  return true;
}
// A ticket's own read is newer than its held row when the full read was cut from an older list: the engine sends that row no more, so each
// rebuild would put the old stage back (a question that comes and goes, 2026-12-31). The newer read is applied to the held board too.
export function holdReads(details) {
  if (!board.whole()) return false;
  const newer = board.rows.filter(t => details[t.id]?.updated > t.updated);
  for (const t of mergeFresh(newer, details)) board.apply(t);
  return newer.length > 0;
}
// Rebuilds of a big board allocate tens of megabytes: space them by board size (250 ms small, 1.5 s at 6,400 tickets).
const ROWS_MIN_MS = 250, ROWS_MAX_MS = 1500, BURST_ROWS = 5; let recent = [], rowsTimer = null, rebuiltAt = 0;
const burst = () => { const t = Date.now(); recent = recent.filter(x => t - x < ROWS_MIN_MS); recent.push(t); return recent.length; };
const rowsGap = () => Math.min(ROWS_MAX_MS, Math.max(ROWS_MIN_MS, Math.round((S.tickets?.length ?? 0) / 4)));
function rebuildRows() { if (!board.whole()) return; rebuiltAt = Date.now(); placeRows(board.rows); fillShort(); derive(); invalidate(); }
function startRowsTimer() {
  const t = setTimeout(() => { rowsTimer = null; if (asleep()) return; if (pressed()) { rowsTimer = startRowsTimer(); return; } rebuildRows(); }, rowsGap());
  t.unref?.(); return t;
}
export function heldGap() { board.gap(); clearTimeout(rowsTimer); rowsTimer = null; } // a gap leaves no held board: a waiting rebuild is dropped, the full read rebuilds

// A short row (a closed ticket the engine sent without its text) that has been read in full, opened, searched for or linked to, is that full
// ticket again: the page shows the whole of it. The rows of closed tickets nobody opened stay short.
// A ticket's own read holds more of each Done-when line than the board list sends (its parents, lock, next check, typed proof and reason). A
// short row read whole keeps the list's form of a line, then takes the ticket's read as the list does (withLineReads), so a closed outcome reads the same as one the list sent whole.
const LINE_EXTRAS = ['parents', 'nextCheck', 'locked', 'waitsFor', 'typedProof', 'reason'];
const dropLineExtras = l => { if (!l || typeof l !== 'object') return l; const o = { ...l }; for (const k of LINE_EXTRAS) delete o[k]; return o; };
export const withFullText = (tickets, detail) => tickets.map(t => { const d = t.short ? detail[t.id] : null; if (!d || d.error || d.partial) return t; const { short, ...full } = { ...t, ...d }; if (!Array.isArray(full.lines)) return full; return withLineReads([{ ...full, lines: full.lines.map(dropLineExtras) }], { [t.id]: d })[0]; });

// After reads: the short rows read whole replace their rows, and the page works from them at once.
// The guard's live reading: a short row and the same ticket read whole must agree on what the list shows. When they differ, the light read
// goes off at once (here, and in the app so the next start keeps it off), and the tickets are read in full again with no reload by hand.
const SAME = ['stage', 'title', 'parent', 'lane'];
export const lightMismatch = (tickets, detail) => tickets.find(t => { const d = t.short && detail[t.id]; return d && !d.error && !d.partial && SAME.some(k => k in d && k in t && d[k] !== t[k]); });
export function lightFault() {
  if (!S.lightRows) return false;
  S.lightRows = false; globalThis.ofLight = false; keep(KEYS.light, '0');
  try { toApp(TYPES.appSet, { key: 'light', value: false }); } catch { /* no app */ }
  queueMicrotask(() => load());
  return true;
}
export function fillShort() {
  if (!S.tickets?.some(t => t.short && S.detail[t.id])) return false;
  if (lightMismatch(S.tickets, S.detail)) { lightFault(); return false; }
  const was = S.tickets;
  S.tickets = withFullText(S.tickets, S.detail);
  if (S.tickets.some((t, i) => t !== was[i])) { derive(); return true; }
  return false;
}

// Searched for: the short rows whose number or title holds the search text are read whole (the first few), so a hit shows its full text.
const FOUND_READS = 20;
const SHORT_BATCH = 16; // tickets read whole at once
export async function readFound(q) {
  const k = String(q ?? '').trim().toLowerCase();
  if (!k) return;
  const ids = (S.tickets ?? []).filter(t => t.short && `${t.id} ${t.title ?? ''}`.toLowerCase().includes(k)).slice(0, FOUND_READS).map(t => t.id);
  if (!ids.length) return;
  await Promise.all(ids.filter(stale).map(readDetail));
  if (fillShort()) invalidate();
}

// What a ticket's list row shows. A detail read is repeated only when this changed (H3): the engine moves `updated` with every entry.
// A ticket by id, from an index made once for each list of tickets: a read asks for hundreds of them, and a scan of the whole board for each was slow.
let indexFor = null, index = null;
export const ticketOf = id => { if (!S.tickets) return undefined; if (indexFor !== S.tickets) { indexFor = S.tickets; index = new Map(S.tickets.map(t => [t.id, t])); } return index.get(id); };
export const rowKey = id => { const t = ticketOf(id); return t ? JSON.stringify([t.stage, t.updated, t.title, t.parent, t.rank, t.blockers, t.blockedBy, t.lane]) : null; };
// Does this ticket's detail need reading? It has none, the last read failed or was only a question row, its row changed since, or the
// engine's open question for it is not the one the detail holds.
function stale(id, whole = null) {
  const d = S.detail[id]; if (!d || d.error || d.partial || S.detailAt[id] !== rowKey(id) || (d.slim && whole?.has(id))) return true;
  const row = S.qrows?.find(q => q.ticket === id);
  return !!row && openQuestion(d.entries ?? [])?.round !== row.round;
}

// ---- One ticket -----------------------------------------------------------------------------------------------------
// Read one ticket into S.detail. Only the newest request for a ticket writes. A failed read keeps what is there, or says why.
export async function readDetail(id) {
  const current = begin(`detail:${id}`);
  try {
    const row = rowKey(id), d = asCancelled(await get(`tickets/${enc(id)}`));
    if (current()) { S.detail[id] = d; S.detailAt[id] = row; }
  } catch (e) {
    if (current() && !S.detail[id]) S.detail[id] = { id, error: e.status === 404 ? 'Outcome Factory has no ticket with this ID.' : e.message };
  }
  return S.detail[id];
}
// After a change to a ticket (a note, an answer): its read is fresh and its "why" is asked again.
export async function reread(id) { delete S.why[id]; return readDetail(id); }

// The "why" of a ticket is read again when its stage or its number of entries changed since it was read.
const whyKeyOf = id => `${ticketOf(id)?.stage}|${S.detail[id]?.entries?.length ?? 0}`;
// Details of tickets the engine no longer lists are dropped, and the oldest past DETAIL_KEEP (the ones in view stay).
const DETAIL_KEEP = 300;
function pruneDetail(keep) {
  const drop = id => { delete S.detail[id]; delete S.detailAt[id]; delete S.why[id]; delete S.whyKey[id]; delete S.ci[id]; delete S.waitWhy[id]; delete S.metrics[id]; delete S.metricsAt[id]; delete S.ciAt[id]; }; // everything read about the ticket goes with it (L11)
  const ids = new Set(S.tickets.map(t => t.id));
  for (const id of new Set([...Object.keys(S.detail), ...Object.keys(S.why), ...Object.keys(S.ci), ...Object.keys(S.detailAt), ...Object.keys(S.waitWhy), ...Object.keys(S.metrics)])) if (!ids.has(id) && !keep.has(id)) drop(id);
  for (const id of Object.keys(S.waitWhy)) if (!keep.has(id) && ticketOf(id)?.stage !== 'waiting') { delete S.waitWhy[id]; delete S.why[id]; delete S.whyKey[id]; } // a ticket that no longer waits on a check keeps no reason for it
  const all = Object.keys(S.detail);
  for (const id of all.slice(0, Math.max(0, all.length - DETAIL_KEEP))) if (!keep.has(id)) drop(id);
}

// Entries are read per ticket, and only when stale: every waiting ticket (for Needs you), and the tickets of the open outcome. The engine's own list of open
// questions fills what they lack (a read that failed, a ticket past the 100 read each time), so every question can be answered.
export async function loadDetails() {
  const r = S.r; // the page this read is for; the route may move while it waits
  const outs = S.outs;
  const want = new Set(S.tickets.filter(t => t.stage === 'waiting').slice(0, 100).map(t => t.id));
  // The outcome in view: the Outcomes page's, or the one picked on the graph (its side pane).
  const o = outs?.find(x => x.id === r.id && r.view === 'outcomes') ?? outs?.find(x => x.id === r.ticket) ?? outs?.find(x => x.id === r.id);
  if (o) { const byOut = Object.fromEntries(outs.map(x => [x.id, x])); for (const k of [o, ...o.kids, ...deepKids(o, { byOut })]) want.add(k.id); } // every ticket of the outcome in view is read, short or whole: its lines, order and reason are what the page draws, and its first entry is when the burndown counts it in (a cap of 40 made a long outcome's start count differ between the two windows)
  if (r.ticket) want.add(r.ticket);
  // A closed outcome sent as a short row (a root, or any ticket with tickets under it) is read whole, so its card keeps its Done-when lines
  // and their met count. Each is read once and none is left out: a cap here made the count differ from the full window.
  const heads = new Set(S.tickets.map(t => t.parent).filter(Boolean)), whole = new Set(want), shut = [];
  for (const t of S.tickets) if (t.short && (t.intent === 'outcome' || !t.parent || heads.has(t.id))) { if (!whole.has(t.id) && (t.stage === 'done' || t.stage === 'cancelled')) shut.push(t.id); want.add(t.id); }
  // Only a ticket whose row changed (or that has no read yet) is read; the ticket on screen is read every time. A long list is read a few at a time.
  const reads = [...want].filter(id => id === r.ticket || stale(id, whole));
  for (let i = 0; i < reads.length; i += SHORT_BATCH) await Promise.all(reads.slice(i, i + SHORT_BATCH).map(readDetail));
  if (reads.length && holdReads(Object.fromEntries(reads.map(id => [id, S.detail[id]])))) { placeRows(board.rows); derive(); }
  for (const id of shut) if (S.detail[id] && id !== r.ticket) S.detail[id] = slimDetail(S.detail[id]);
  fillShort();
  // A closed outcome filled from its read is no longer short, so it is not in `want`: its slim read stays too, or the next load finds the row short and reads it again.
  pruneDetail(new Set([...want, ...Object.keys(S.detail).filter(id => S.detail[id]?.slim)]));
  // Its pull request and checks, read from GitHub through the engine: the ticket in view, and the waiting cards drawn on the graph. Home and the other pages ask for none.
  const ciWant = [r.ticket, ...(r.view !== 'graph' ? [] : S.tickets.filter(t => (t.stage === 'waiting' || t.stage === 'held') && !(S.asking?.has(t.id))).slice(0, 40).map(t => t.id))].filter(Boolean);
  // Read again only when older than a minute, as the metrics below are: two full reads close together ask once (the ticket on screen is read every time).
  await Promise.all([...new Set(ciWant)].filter(id => id === r.ticket || !(S.lastOk - (S.ciAt[id] ?? -Infinity) < METRICS_TTL_MS)).map(async id => {
    const current = begin(`ci:${id}`);
    const c = await optional(`tickets/${enc(id)}/ci`).catch(() => null);
    if (!current()) return;
    S.ciAt[id] = S.lastOk; // the full read's own clock: a look at the clock here would shift the answer loop's deadlines
    if (c) S.ci[id] = c; else if (S.ci[id]?.pr) S.ci[id] = { ...S.ci[id], stale: true };
  }));
  // An outcome's done-when values: read again when they are older than a minute.
  if (o && !(o.id in S.metrics && Date.now() - (S.metricsAt[o.id] ?? 0) < METRICS_TTL_MS)) { S.metrics[o.id] = await optional(`metrics?ticket=${enc(o.id)}`).catch(() => null); S.metricsAt[o.id] = Date.now(); }
  // A finished outcome's report: read once each time its pane opens, never on a refresh. The engine reads its impact values
  // live on every read (ruling: read live on every open), so the read is not awaited here.
  const pane = r.view === 'graph' ? outs?.find(x => x.id === r.ticket) : null; // the graph's outcome pane shows the report
  if (!pane || !finished(pane)) S.reportOpen = null;
  else if (S.reportOpen !== pane.id) { S.reportOpen = pane.id; readReport(pane.id); }
  const sel = r.ticket && splitWaits(S.tickets.filter(t => t.id === r.ticket), S.detail)[0];
  if (sel?.stage === 'held') {
    const w = S.waitWhy[sel.id];
    // Its question was answered and the run has not read it yet: the answer is in, and the page says what the ticket waits for.
    // The store holds a code and its facts; views/sheet.js has the words.
    const es = S.detail[sel.id]?.entries ?? [], lastQ = es.filter(e => e.kind === 'question').at(-1), said = !!lastQ && es.some(e => e.kind === 'answer' && e.round === lastQ.round);
    const paused = S.config?.paused ?? S.stats?.paused;
    // The engine's own reason, when its read has one (explain of GET /api/tickets/:id), comes before any guess.
    const ex = said ? null : turnWords(S.detail[sel.id]) ?? S.detail[sel.id]?.explain ?? null;
    S.why[sel.id] = said && paused ? { code: 'answer-paused' } : ex ? { code: 'explain', text: ex } : w ? { code: 'step-wait', step: w.step || null, error: w.error ?? null, retryAt: w.retryAt ?? null } : said ? { code: 'answer-in' } : { code: 'wait-check' };
  } else if (r.ticket && (!(r.ticket in S.why) || S.whyKey[r.ticket] !== whyKeyOf(r.ticket))) {
    const key = whyKeyOf(r.ticket), current = begin(`why:${r.ticket}`);
    const w = await optional(`tickets/${enc(r.ticket)}/why`).catch(() => null);
    if (!current()) return;
    // The engine's own explain text, when it sends one, is shown as it is.
    const ex = turnWords(w) ?? w?.explain ?? S.detail[r.ticket]?.explain ?? null;
    S.whyKey[r.ticket] = key;
    S.why[r.ticket] = ex ? { code: 'explain', text: ex } : w?.why && !['running now', 'done'].includes(w.why) ? { code: 'engine', text: w.why } : null;
  }
}
// The done report of outcome `id` (GET /api/reports/:id). A 404 is a report not written yet, never a missing route; a failed read keeps
// the last report it had. The last report stays on screen while a new read runs.
export async function readReport(id) {
  const current = begin(`report:${id}`), had = S.reports[id]?.data ?? null;
  delete S.reports[id]; S.reports[id] = { state: 'loading', data: had }; trimReports(id); invalidate(); // the newest read goes last, so the oldest go first
  let next;
  try { next = { state: 'ok', data: await get(`reports/${encodeURIComponent(id)}`) }; } catch (e) {
    next = e.status === 404 ? { state: 'none', data: null } : { state: 'error', data: had, error: e.message };
  }
  if (!current()) return;
  S.reports[id] = next; invalidate();
}
// Read the open ticket's details again (the route changed, or Reopen) and draw.
export const loadDetailsAndDraw = () => loadDetails().then(() => invalidate());

// ---- The live stream and the clocks ---------------------------------------------------------------------------------------
// A step event says why a run waits on a check; the ticket read does not carry it.
export function noteStep(st) {
  const id = String(st?.run ?? '').split('#')[0];
  if (st?.state === 'waiting' && id) { S.waitWhy[id] = { step: String(st.id ?? '').split('/').pop(), error: st.output?.error ?? null, retryAt: st.output?.retryAt ?? null }; delete S.why[id]; }
}
// The bar names an engine that is away at once, and drops the line when it is back. It is wired when this file loads, not in startLive: the
// page starts live only after its first full read, and on a big board that read is long (an engine that left in that time was named late).
watchAway(() => invalidate('bar'));
export function startLive(params = new URLSearchParams(globalThis.location?.search ?? '')) {
  live = createLive({
    url: streamUrl, onRefresh: load, onStep: noteStep, onRow: applyHeld, onGap: heldGap,
    // A work stream's layout changed elsewhere, or the stream is back and may have missed that: the graph reads it again.
    onLayout: d => layoutChanged(typeof d.stream === 'string' ? d.stream : null), onBack: () => { heldGap(); layoutChanged(null); homeChanged(); }, onThroughput: homeChanged, // a stream that comes back reads Home once; a `throughput` message reads it at once
    // The engine's config reloaded (pause, lanes, a stream's outcomes): the config the page holds is read again; the full read follows.
    onConfig: () => { if (S.config !== undefined) optional('config').then(x => { S.config = x; invalidate(); }).catch(() => {}); },
    canStream: () => 'EventSource' in globalThis && !params.has('demo'),
    // An open stream does not end an error: only a read that works does (a ticket read can answer 500 while the stream is open).
    onState: st => { if (S.live !== 'offline') setLive(st); else if (st === 'live') live.startPolling(); },
  });
  live.connect();
  return live;
}
// A running ticket's "for 12 min" is time-derived: the page redraws now and then, but only while a run is running (L5). The timer is
// started when a read finds a running run and stopped when none is left; nothing ticks on an idle board.
let clock = null;
export const clockOn = () => clock !== null;
export function syncClock() {
  const need = !!S.runs?.some(r => r.state === 'running');
  if (need && clock === null) clock = setInterval(() => { if (S.r.view !== 'new' && S.runs.some(r => r.state === 'running')) invalidate(); else syncClock(); }, RUNNING_DRAW_MS);
  else if (!need && clock !== null) { clearInterval(clock); clock = null; }
}
export function startClocks() { syncClock(); armStartWait(setLive); }

// The set of ticket ids that ask you: the same Set object when a read brought the same ids, so what is built from it (the cards) is kept.
export const sameSet = (was, ids) => (!ids ? null : was && was.size === new Set(ids).size && ids.every(id => was.has(id)) ? was : new Set(ids));
