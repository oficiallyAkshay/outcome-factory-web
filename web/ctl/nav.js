// Navigation: turn the address into S.r, settle redirects first, and open rows, tickets and runs. It also owns the small
// page-level toggles of the lists (rail, filters, Runs page).
import { S, invalidate } from '../core/store.js';
import { viewModel } from '../core/vm.js';
import { optional } from '../core/api.js';
import { resolveRoute, routeModel, keepWs, parseCurrent, writeHash, go, back, historyLength, onRoute, keepRoute } from '../core/router.js';
import { register, fallback, on } from '../core/dispatch.js';
import { send, TYPES, inApp } from '../core/bridge.js';
import { seenAt, markSeen } from '../core/persist.js';
import { makeHash } from '../model/route.js';
import { load, loadDetailsAndDraw, readFound } from './load.js';
import { readMeters } from './meters-read.js';
import { ensureLayout } from './layout.js';
import { loadStatuses } from './statuses.js';
import { readCells } from '../slot-cells.js';

// The one place S.r is assigned. Called when the address changes (hashchange, popstate, go, replace) and at start.
// The Outcomes page is gone: its addresses open the same outcome's pane on the graph. Only the tour still
// shows that page (S.outcomesPage). Returns the graph address, or null.
// A question never opens a pane over the graph: its Needs address opens the question box beside the card that holds it.
function paneAddress(r) {
  if (r.view === 'needs' && r.ticket) {
    const host = S.outs && viewModel().asks.find(a => a.t.id === r.ticket)?.outcome?.id;
    if (!host) return null;
    S.gq = r.ticket; S.gshut = null; S.askOnly = host; S.gtab = 'overview';
    return makeHash({ view: 'graph', id: null, ticket: host });
  }
  if (r.view !== 'outcomes' || S.outcomesPage) return null;
  if (!r.id) return '#/graph';
  S.gtab = r.tab === 'plan' || r.tab === 'needs' ? 'overview' : r.tab;
  if (r.tab === 'needs') { S.gq = r.ticket ?? null; S.gshut = null; S.askOnly = r.id; } else S.askOnly = null; // another tab opens the pane itself, not only the question box
  return makeHash({ view: 'graph', id: null, ticket: r.tab === 'tickets' && r.ticket ? r.ticket : r.id });
}

export function applyRoute() {
  const asked = parseCurrent();
  const settle = p => resolveRoute(p, routeModel()); // every redirect, before anything draws
  const first = paneAddress(asked) ? asked : settle(asked);
  const pane = paneAddress(first);
  if (pane) writeHash(pane);
  const r = pane ? settle(parseCurrent()) : first;
  if (!pane && makeHash(r) !== makeHash(asked)) writeHash(makeHash(r));
  const changed = r.id !== S.r.id || r.ticket !== S.r.ticket || r.view !== S.r.view;
  if (r.id && r.id !== S.r.id) {
    // "Since you looked": the time of the last visit, read once per page load, then moved to now.
    if (!(r.id in S.seen)) S.seen[r.id] = seenAt(r.id);
    markSeen(r.id);
  }
  if (r.ticket !== S.r.ticket) { S.note = {}; S.sent = null; }
  // Where a ticket was opened from, so Esc goes back there and not to a fixed tab.
  if (r.ticket && !S.r.ticket && S.r.view) S.origin = makeHash(S.r);
  if (!r.ticket) { S.origin = null; S.tmodal = false; }
  if (r.view === 'outcomes' && r.id && r.id !== S.r.id) S.tfilter = 'all';
  if (['outcomes', 'graph'].includes(r.view) && r.id && S.outs?.some(o => o.id === r.id)) S.lastOut = r.id;
  const sameSel = r.id === S.r.id && r.view === S.r.view && (r.view !== 'needs' || r.ticket === S.r.ticket); // on Needs you a new question is a new pick
  if ((S.garr.on || S.garr.undo.length) && (r.view !== S.r.view || r.id !== S.r.id || r.ws !== S.r.ws)) S.garr = { scope: null, on: false, undo: [] }; // Move cards belongs to the level it was turned on for
  const toGraph = r.view === 'graph' && S.r.view !== 'graph';
  if (r.view !== 'needs' && ['home', 'graph', 'learning'].includes(r.view)) S.needsFrom = r.view;
  S.r = r; if (r.view === 'graph') keepWs(r.ws); // the workstream a bare graph address opens next time
  if (toGraph) readMeters(); // the strip does not wait for the next tick
  if (r.view === 'graph') ensureLayout(r.ws); // a work stream's graph reads its layout from the engine, once
  S.tabRoutes = keepRoute(r, S.tabRoutes); // the tabs remember their page; a reload keeps this one
  if (!sameSel) S.railFollow++; // the rail scrolls to the open outcome once, on the next draw
  if (r.view === 'learning' && S.lessons === undefined) optional('lessons').then(x => { S.lessons = x; invalidate(); }).catch(e => { S.lessons = null; S.error = e.message; invalidate(); });
  if ((r.view === 'setup' || r.view === 'home' || r.view === 'graph') && S.config === undefined) optional('config').then(x => { S.config = x; invalidate(); }).catch(() => { S.config = null; invalidate(); });
  if (r.view === 'setup' && S.integrations === undefined) optional('integrations').then(x => { S.integrations = x; invalidate(); }).catch(() => { S.integrations = null; invalidate(); });
  if (r.view === 'setup') readCells().then(x => { S.cells = x; invalidate(); }).catch(() => { S.cells ??= null; invalidate(); }); // the Cells row's counts, read again on each visit
  if (r.view === 'setup' && inApp()) send(TYPES.appGet); // the app's own settings come back through window.ofApp
  if (r.view === 'setup' && S.statuses === undefined) loadStatuses();
  if (r.view === 'setup' && S.roles === undefined) optional('roles').then(x => { S.roles = x; invalidate(); }).catch(() => { S.roles = null; invalidate(); });
  invalidate();
  if (changed && S.tickets) loadDetailsAndDraw();
}
onRoute(applyRoute);

// Open a ticket from a row or a link: on its outcome when it has one, else on a page of its own.
const ticketTarget = id => { const o = S.outs?.find(x => x.kids.some(k => k.id === id)); return o ? { view: 'outcomes', id: o.id, tab: 'tickets', ticket: id } : { view: 'ticket', id: null, tab: null, ticket: id }; };
export function openTicketRow(id) {
  const here_ = S.outs?.find(x => x.id === S.r.id);
  if (['learning', 'setup'].includes(S.r.view)) return go(ticketTarget(id)); // these pages have no ticket of their own: open it on its outcome
  if (S.r.view === 'outcomes' && here_ && !here_.kids.some(k => k.id === id)) { // a link to a ticket in another outcome
    const o = S.outs.find(x => x.kids.some(k => k.id === id));
    if (o) return go({ id: o.id, tab: 'tickets', ticket: id });
  }
  return go(S.r.view === 'outcomes' ? { tab: 'tickets', ticket: id } : { ticket: id });
}

register('retry', () => load());
register('rail', ({ arg }) => { if (arg !== 'done') return false; S.railDone = !S.railDone; invalidate(); });
// Back: where you came from, or the graph when there is nowhere to go back to.
export const goBack = () => (historyLength() > 1 ? back() : go({ view: 'graph', id: null, ticket: null }));
register('back', ({ e }) => { e.preventDefault(); return goBack(); });
register('tfilter', ({ arg }) => { S.tfilter = arg; invalidate(); });
register('act', ({ arg }) => { if (!arg.startsWith('filter:')) return false; S.afilter = arg.slice(7); invalidate(); });
on('input', e => { if (e.target.id === 'rail-q') { S.railQ = e.target.value; invalidate(); readFound(S.railQ); } });

// Clicks no named action took: a row or link that opens a ticket, and a run's ticket.
fallback(({ e, act }) => {
  if (S.r.view === 'new' && act) return true; // on New outcome an unknown action does nothing
  const row = e.target.closest('[data-ticket]');
  if (row) { e.preventDefault(); openTicketRow(row.dataset.ticket); return true; }
  const run = e.target.closest('[data-run-ticket]');
  if (run) { e.preventDefault(); go(ticketTarget(run.dataset.runTicket)); return true; }
  return false;
});
