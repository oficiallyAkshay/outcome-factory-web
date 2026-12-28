// The route. The hash is the only source: parse it, settle every redirect BEFORE anything draws, and write it back.
// resolveRoute is pure (a route and a model in, a route out). go and replace change the hash and tell the one listener.
// S.r is a copy the nav controller makes from the hash; nothing else assigns it. The route is kept in both stores (core/persist.js).
import { parseHash, makeHash, rememberRoute } from '../model/route.js';
import { KEYS, loadTabRoutes, saveTabRoutes, saveRoute, loadRoute, session, local, kept, set } from './persist.js';
import { rowOf } from '../model/lanes.js';
import { viewModel } from './vm.js';
import { S } from './store.js';

const norm = r => parseHash(makeHash(r));

// The workstream a graph address with none opens: the one holding its picked card, else the last one opened (kept), else the
// one with the first open outcome, else the first. Null until the lanes and outcomes are read.
export const keepWs = ws => { if (ws) set(KEYS.lastWs, ws); };
export function wsFor(r) {
  const cfg = S.laneCfg, outs = S.outs;
  if (!cfg?.lanes?.length || !outs) return null;
  const laneOf = o => rowOf(cfg, { lane: o.head?.lane ?? null });
  const o = r.ticket && outs.find(x => x.id === r.ticket || x.kids.some(k => k.id === r.ticket));
  if (o) return laneOf(o);
  const last = kept(KEYS.lastWs);
  if (last && cfg.lanes.some(l => l.id === last)) return last;
  const live = outs.find(x => !x.reached);
  return live ? laneOf(live) : cfg.lanes[0].id;
}
export const routeModel = () => ({ outs: S.outs, asks: () => viewModel().asks, ws: wsFor, hasWs: id => !S.laneCfg?.lanes?.length || S.laneCfg.lanes.some(l => l.id === id) });

// Every redirect the page makes, in one pass, so a draw never has to navigate:
//   outcomes with no outcome open     -> the first outcome not yet reached (else the first)
//   a ticket that belongs to an outcome -> that outcome's Tickets tab on the ticket
//   needs with no ticket              -> the oldest question
//   the graph inside an outcome       -> its workstream's graph with that outcome (or the ticket the address named) picked:
//                                        there is no ticket graph of one outcome, so an old link still lands
//   the graph with no workstream      -> a workstream: the picked card's, else the last one opened, else the first with open work
//                                        (no graph of all workstreams)
// model: { outs: outcomes | null, asks: list of asks | () => list, ws: route -> workstream id | null }. Returns the route itself when nothing changes.
export function resolveRoute(route, model = {}) {
  let r = route;
  const { outs } = model;
  const asks = () => (typeof model.asks === 'function' ? model.asks() : model.asks) ?? [];
  for (let n = 0; n < 4; n++) {
    let next = null;
    if (r.view === 'outcomes' && !r.id && outs?.length) {
      const first = outs.find(o => !o.reached) ?? outs[0];
      next = norm({ ...r, id: first.id });
    } else if (r.view === 'ticket' && r.ticket) {
      const o = outs?.find(x => x.kids.some(k => k.id === r.ticket));
      if (o) next = norm({ view: 'outcomes', id: o.id, tab: 'tickets', ticket: r.ticket });
    } else if (r.view === 'needs' && !r.ticket) {
      const a = asks()[0];
      if (a) next = norm({ view: 'needs', ticket: a.t.id });
    } else if (r.view === 'graph' && r.id) {
      next = norm({ ...r, id: null, ticket: r.ticket ?? r.id });
    } else if (r.view === 'graph' && (!r.ws || (model.hasWs && !model.hasWs(r.ws))) && model.ws) { // no workstream, or one the board does not have (a saved address from another board)
      const w = model.ws({ ...r, ws: null });
      if (w) next = norm({ ...r, ws: w });
    }
    if (!next || makeHash(next) === makeHash(r)) return r;
    r = next;
  }
  return r;
}

const loc = () => globalThis.location, hist = () => globalThis.history;
export const currentHash = () => loc()?.hash ?? '';
export const parseCurrent = () => parseHash(currentHash());
// The address of the page you are on, as a string: a controller keeps it before an await and asks `still(at)` after, so a
// request that finishes after you moved on does not move you again (SM2).
export const here = () => makeHash(S.r);
export const still = at => at === here();

let handler = () => {};
export const onRoute = fn => { handler = fn; };

// Change the route by a patch to the current one: a new history entry, then the listener.
export function go(patch) {
  const h = makeHash({ ...S.r, ...patch });
  if (currentHash() !== h) hist()?.pushState(null, '', h);
  handler();
}
// Settle the address against what is loaded now (a redirect needs the outcomes): when it changes, write it and tell the listener.
export function settleRoute() {
  const cur = parseCurrent(), r = resolveRoute(cur, routeModel());
  if (makeHash(r) === makeHash(cur)) { if (cur.view === 'needs' && cur.ticket) handler(); return false; } // an old Needs address opens its question in the graph's box once the questions are read
  hist()?.replaceState(null, '', makeHash(r));
  handler();
  return true;
}
// Write the settled address without telling the listener (the listener itself is the caller).
export const writeHash = h => { if (currentHash() !== h) hist()?.replaceState(null, '', h); };
// Swap the current entry (a pick on the graph: Back leaves the graph instead of walking every click).
export function replace(patch) { hist()?.replaceState(null, '', makeHash({ ...S.r, ...patch })); handler(); }
// Swap the current entry for an address (a redirect, or Esc back to where a ticket was opened from).
export function replaceHash(h) { hist()?.replaceState(null, '', h); handler(); }
export function pushHash(h) { if (currentHash() !== h) hist()?.pushState(null, '', h); handler(); }
export const back = () => hist()?.back();
// The one route listener. apply() turns the address into the page's route (and what follows from it); routed() runs it and is what
// go() and replace() call; fromAddress() is for the browser's own events. Back fires popstate and then hashchange for one move,
// so an address already applied is not applied again.
export function routeListener(apply, cur = currentHash) {
  let applied = null;
  const routed = () => { apply(); applied = cur(); };
  return { routed, fromAddress: () => { if (cur() !== applied) routed(); } };
}
export const historyLength = () => hist()?.length ?? 0;

// ---- Kept across a reload -----------------------------------------------------------------------------------
// The page you were on is kept in both stores (session first on a restore). Home is the default and is not kept.
// tabs: the addresses the top tabs remember now (read from the stores when not given); returns them with this one in.
export function keepRoute(r, tabs) {
  const h = makeHash(r), next = rememberRoute(tabs ?? loadTabRoutes(), h);
  saveTabRoutes(next);
  saveRoute(r.view === 'home' ? null : h, [session(), local()]);
  return next;
}
// A reload keeps the page you were on: the app may open with no hash, so the last one is restored.
export function restore() {
  const h = location.hash;
  if (h && h !== '#' && h !== '#/') return;
  const saved = loadRoute([session(), local()]);
  if (saved && /^#\/[a-z]/.test(saved)) hist()?.replaceState(null, '', saved);
}
