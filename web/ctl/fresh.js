// Fresh data on every action: the ticket acted on, its parents and the open questions are read at once, merged into
// the one list every view derives from (card, tip, rail, outcome page), and the page is redrawn only when something it shows changed.
// Reads of the same ids within FRESH_DEDUPE_MS share one fetch. The stream and the poll still run; this is the click path.
import { get, optional, bumpData } from '../core/api.js';
import { S, invalidate, asleep } from '../core/store.js';
import { on } from '../core/dispatch.js';
import { rowKey, load, sameSet, holdReads } from './load.js';
import { derive } from '../core/model.js';
import { FRESH_DEDUPE_MS, FRESH_HOVER_MS, SETTLE_MS, READ_POLL_MS, READ_BACKOFF_MAX_MS } from '../core/timing.js';
import { mergeFresh, withParents, asCancelled } from '../model/tickets.js';
import { openQuestion, withOpenQuestions } from '../model/questions.js';
import { holdEdits } from '../model/graph-edit.js';

const enc = encodeURIComponent;
const freshAt = new Map();
export const forgetFresh = () => freshAt.clear(); // a test starting clean
export const heldFresh = () => freshAt.size;
// What a fresh read can change that the page shows: the tickets read (stage, parent, rank, title, time, waits, and their lines with each
// line's proof read: its state, check-ins and edits), who asks you, each one's question round.
const sigOf = want => JSON.stringify([want.map(id => { const t = S.tickets.find(x => x.id === id); return t && [t.stage, t.parent, t.rank, t.title, t.updated, t.blockers, t.blockedBy, t.lines]; }),
  S.asking ? [...S.asking].sort() : null, want.map(id => openQuestion(S.detail[id]?.entries ?? [])?.round ?? null)]);

export async function freshen(ids = [], { force = false, now = Date.now } = {}) {
  if (!S.tickets || S.live === 'offline' || asleep()) return false;
  const want = withParents(ids, S.tickets).slice(0, 12), key = want.slice().sort().join(',');
  if (!force && now() - (freshAt.get(key) ?? 0) < FRESH_DEDUPE_MS) return false;
  const t = now(); for (const [k, at] of freshAt) if (t - at >= FRESH_DEDUPE_MS) freshAt.delete(k); // a key older than the window never dedupes again: a day of hovers keeps none
  freshAt.set(key, t);
  const [got, qs] = await Promise.all([
    Promise.all(want.map(id => get(`tickets/${enc(id)}`).then(d => [id, asCancelled(d)]).catch(() => null))),
    optional('questions?state=open&limit=1000').catch(() => null),
  ]);
  const det = Object.fromEntries(got.filter(Boolean));
  const was = sigOf(want);
  ({ tickets: S.tickets, held: S.gheld } = holdEdits(mergeFresh(S.tickets, det), S.gheld, now)); Object.assign(S.detail, det); holdReads(det); // a line or order change on its way stays
  for (const id of Object.keys(det)) S.detailAt[id] = rowKey(id); // the merged row is what this read saw
  if (Array.isArray(qs)) { S.qrows = qs; S.asking = sameSet(S.asking, qs.map(q => q.ticket)); }
  if (sigOf(want) === was) return false; // nothing changed: nothing is drawn, so a hover or a pop stays as it is
  bumpData(); // a full read that began before this is older than what was just merged
  derive(); S.detail = withOpenQuestions(S.detail, S.qrows); derive();
  invalidate();
  return true;
}
// ---- The one re-read loop (H3) ---------------------------------------------------------------------------------------------
// After an answer or a new ticket the page waits for the engine to move. ONE loop does that for every ticket waited on: it reads
// each of them (and their parents, and the open questions) again, after READ_POLL_MS, then twice that, and so on up to
// READ_BACKOFF_MAX_MS, until each one's `done()` holds or its time is up. Chasing again cancels the running loop and starts one for
// all of them, so there is never more than one. Reads are `freshen` (a few GETs), or one full load() when `full` is set (a ticket
// the page does not list yet).
const chasing = new Map(); // id -> { done, until, at, full, end }
let chaseToken = 0;
export const chasingIds = () => [...chasing.keys()];
export const stopChasing = () => { chaseToken++; for (const c of chasing.values()) c.end(); chasing.clear(); };
const sleep = ms => new Promise(r => setTimeout(r, ms).unref?.());
export function chase(id, { done, until = SETTLE_MS, full = false, wait = sleep } = {}) {
  // Chasing an id again keeps the callers of the first chase waiting: all of them are released when this one ends.
  const entry = { done, until, at: Date.now(), full, ends: [...(chasing.get(id)?.ends ?? [])], end: () => entry.ends.forEach(f => f()) };
  const finished = new Promise(r => { entry.ends.push(r); });
  chasing.set(id, entry);
  const mine = ++chaseToken; // a loop already running sees the new token and stops: this one carries every id
  (async () => {
    for (let i = 0; chasing.size && chaseToken === mine; i++) {
      await wait(Math.min(READ_BACKOFF_MAX_MS, READ_POLL_MS * 2 ** i));
      if (chaseToken !== mine) return;
      const ids = chasingIds(), anyFull = [...chasing.values()].some(c => c.full);
      try { if (anyFull) await load(); else await freshen(ids, { force: true }); } catch { /* the next read asks again */ }
      if (chaseToken !== mine) return;
      let ended = false;
      for (const [k, c] of chasing) if (c.done() || Date.now() - c.at > c.until) { chasing.delete(k); c.end(); ended = true; }
      if (ended) invalidate();
    }
  })();
  return finished;
}
// The ids an element on the page stands for: a cell, a child row, a question chip, a row, a graph node.
export const idsOf = el => [el.closest?.('[data-tk]')?.dataset.tk, el.closest?.('[data-kid-id]')?.dataset.kidId, el.closest?.('[data-ask-node]')?.dataset.askNode,
  el.closest?.('[data-ticket]')?.dataset.ticket, el.closest?.('[data-id]')?.dataset.id?.replace(/^o:/, '')].filter(Boolean);
const routeIds = () => [S.r?.ticket, S.r?.id];

// The action paths: a click (before anything else takes it), a hover that rests on a cell, a child row or a Done-when line (its
// outcome's read carries the line's proof: samples, state and next check), a typed Find, a new address.
export const onClickFresh = e => { const ids = idsOf(e.target); const a = e.target.closest?.('a[href^="#/"], .tbtn, [role=tab], button'); if (ids.length || a) return freshen(ids.length ? ids : routeIds()); };
let hov = 0;
export const onHoverFresh = e => { const pl = e.target.closest?.('.dw-r[data-of]')?.dataset.of; // a line of the outcome panel: its outcome
  const ids = pl ? [pl] : e.target.closest?.('.oc-tk[data-tk], .oc-kid[data-kid-id]') || e.target.closest?.('.oc-row[data-line]') ? idsOf(e.target) : []; if (!ids.length) return; clearTimeout(hov); hov = setTimeout(() => freshen(ids), FRESH_HOVER_MS); hov.unref?.(); };
export const onFindFresh = e => { if (e.target.closest?.('[data-find], .gfind, #find, #g-find')) return freshen([]); };
export const onRouteFresh = () => freshen(routeIds());
on('click', onClickFresh, { capture: true });
on('mouseover', onHoverFresh);
on('input', onFindFresh);
