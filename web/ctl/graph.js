// The graph: picking, opening and linking nodes, the camera, Find, the beacon, the tool toggles and the
// graph pane's tabs. Registers its actions; the graph itself (web/graph/*.js) is called as it is.
import { S, invalidate, afterDraw, flush } from '../core/store.js';
import { send as sendSave } from '../core/save.js';
import { go, replace } from '../core/router.js';
import { register, on } from '../core/dispatch.js';
import { gscope, derive, savedLayout, hasLayout } from '../core/model.js';
import { byIdFocus, focusAfterPaint, afterPaint } from '../core/mount.js';
import { step } from '../model/lists.js';
import { KEYS, set as keep, setJson, writeLayout, local } from '../core/persist.js';
import { writeSaved, writeNote, writeStreamNote, writeNoteSize, sendFrame, rememberLayout, restoreLayout } from './layout.js';
import { makeFrame, moveFrame, resizeFrame, dropCard, union, fitOf, presetLayout } from '../model/frames.js';
import { streamOf, textSize, nodeScope, nextStreamNoteId } from '../model/stream-layout.js';
import { rowOf } from '../model/lanes.js';
import { fitFrames, CARD } from '../graph/layout.js';
import { COPIED_MS, LINK_ERR_MS, UNDO_MS, EDIT_HOLD_MS, GRAPH_FLY_DELAY_MS, FIND_RING_MS } from '../core/timing.js';
import { pathTo, FIND_ROWS } from '../model/tickets.js';
import { ownedIds } from '../model/tree.js';
import { resetGraph, flyTo, fitAll, forgetPlaces, graphState } from '../graph/camera.js';
import { clearSelection } from '../graph/input.js';
import { attachCards, closePops } from '../card/hover.js';
import { cardModel } from '../model/card.js';
import { viewModel } from '../core/vm.js';
import { load, readReport, readFound } from './load.js';
import { readMeters } from './meters-read.js';
import { loopReason, linkEdit, unlinkEdit, orderEdit, columnOrderEdit, editFields } from '../model/graph-edit.js';
import { signPick, justSigned } from './pause.js';

// ---- Picking and opening a node -----------------------------------------------------------------------------------
// A pick replaces the address, so Back leaves the graph instead of walking every click.
export function pickNode(n) {
  if (S.gsign) return signPick(n); // the Stop sign mode: an outcome card takes the sign, anything else does nothing
  if (justSigned()) return; // the second click of a double-click that put a sign on
  if (n?.kind === 'portal') return; // another work stream is no ticket: its list opens its outcomes, a double click opens it
  S.askOnly = null; S.askCard = null; S.gshut = null; S.gclosed = {};
  replace({ ticket: n?.kind === 'start' ? null : n?.key ?? null });
}
// The Plan tab's graph: a pick replaces too; a double click opens the ticket in full.
export const planPick = n => replace({ ticket: n?.kind === 'start' ? null : n?.key ?? null });
export function planOpen(n) { if (n?.kind !== 'ticket') return; S.tmodal = true; go({ ticket: n.key }); }
// Double-click: a portal opens its workstream; a ticket opens its full view over the graph. An outcome card stays where it is
// on its workstream's graph: there is no graph inside an outcome.
export function openNode(n) {
  if (!n || S.gsign || justSigned()) return;
  if (n.kind === 'portal') return go({ view: 'graph', ws: n.ws, id: null, ticket: n.items?.length === 1 ? n.items[0].key : null }); // into that workstream
  if (n.kind !== 'ticket' || !n.outcome) return;
  S.tmodal = true; go({ ticket: n.key }); // a ticket opens in full, over the graph
}
// Editing an outcome graph: draw a line (the dragged-to card waits on the dragged-from card), click a line to take it off,
// drag a card up or down its column to set who gets slots first. Each change is drawn at once, before the engine answers:
// its fields go on the tickets at once and are held (S.gheld) through every read until the engine shows them (load.js), so a board
// update that lands during or after the write never takes the change back. The writes of one change go out together; changes go
// out one after another, in the order made. A refused write puts the graph back and says why for a few seconds. An Undo shows at once.
const graphErr = (msg, step = 'edit_refused') => { S.linkErr = msg; S.linkWhy = step; setTimeout(() => { if (S.linkErr === msg) { S.linkErr = null; invalidate(); } }, LINK_ERR_MS).unref?.(); };
const why = err => String(err.message ?? err).replace(/[.\s]+$/, '');
const send = async steps => { const got = await Promise.allSettled(steps.map(x => sendSave(x.path, x.body, 'PUT'))); const bad = got.find(r => r.status === 'rejected'); if (bad) throw bad.reason; };
let undoN = 0, editN = 0, queue = Promise.resolve();
// Draw the edit now, graph included (S.gnow, draw.js): not after the release lets the held draw go, and not a frame after the page.
const drawNow = () => { S.gnow = true; invalidate(); flush(); };
const setRows = fields => { S.tickets = (S.tickets ?? []).map(t => (fields[t.id] ? { ...t, ...fields[t.id] } : t)); derive(); invalidate(); };
function applyEdit(edit, fail, undoable = true) {
  if (!edit.run.length) return;
  const n = ++editN, fields = editFields(S.tickets, edit.run), by = new Map((S.tickets ?? []).map(t => [t.id, t]));
  const before = Object.fromEntries(Object.entries(fields).map(([id, f]) => [id, Object.fromEntries(Object.keys(f).map(k => [k, by.get(id)?.[k]]))]));
  for (const [id, f] of Object.entries(fields)) S.gheld[id] = { fields: { ...S.gheld[id]?.fields, ...f }, n, until: null };
  S.linkErr = null;
  const id = undoable ? ++undoN : null;
  if (undoable) { S.gundo = { id, text: edit.text, undo: edit.undo, at: Date.now() }; setTimeout(() => { if (S.gundo?.id === id) { S.gundo = null; invalidate(); } }, UNDO_MS).unref?.(); }
  setRows(fields); drawNow();
  const done = queue.then(async () => {
    try {
      await send(edit.run);
      for (const k of Object.keys(fields)) if (S.gheld[k]?.n === n) S.gheld[k].until = Date.now() + EDIT_HOLD_MS;
    } catch (err) {
      const back = {}; // only what no later change has taken over goes back
      for (const k of Object.keys(fields)) if (S.gheld[k]?.n === n) { delete S.gheld[k]; back[k] = before[k]; }
      if (id && S.gundo?.id === id) S.gundo = null;
      setRows(back); graphErr(`${fail}: ${why(err)}.`, 'edit_failed'); drawNow();
    }
    await load(); invalidate();
  });
  queue = done.catch(() => {});
  return done;
}
export function linkNodes({ blocker, blocked }) {
  const links = viewModel().graph?.links ?? [];
  if (links.some(l => l.source === blocker.id && l.target === blocked.id)) { graphErr(`${blocked.key} already waits on ${blocker.key}.`, 'link_exists'); return drawNow(); }
  const loop = loopReason(links, blocker, blocked);
  if (loop) { graphErr(`Could not link: ${loop}.`, 'link_loop'); return drawNow(); }
  return applyEdit(linkEdit(blocker, blocked), 'Could not link');
}
export const unlinkNodes = ({ from, to }) => S.gsign ? undefined : applyEdit(unlinkEdit(S.outs ?? [], from, to), 'Could not remove the line');
// col: the keys of the moved card's column, top first, in their new order. The lane is every outcome card of the workstream in slot order.
// A reorder sets the column's order, so a spot you kept for one of its cards gives way: else the next draw puts the card back there.
export function orderNodes({ moved, col }) {
  const ids = new Set((viewModel().graph?.nodes ?? []).filter(n => col.includes(n.key)).map(n => n.id)), scope = gscope(), { saved, frames } = savedLayout(scope);
  const gives = id => ids.has(id) && !frames.some(f => f.members.includes(id)); // a card in a frame keeps its spot
  if (Object.keys(saved).some(gives)) writeSaved(scope, Object.fromEntries(Object.entries(saved).filter(([id]) => !gives(id))));
  return applyEdit(orderEdit(laneOf(), col, moved), 'Could not move the card');
}
const laneOf = () => (viewModel().graph?.nodes ?? []).filter(n => n.kind === 'outcome').sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || String(a.key).localeCompare(String(b.key))).map(n => n.key);
// One order: a save that moves cards on a work stream's graph reads each column of outcome cards top to bottom,
// as drawn with the spots just kept (`spots`: { id: [x, y] }), and sends the lane order in the same save when it differs, so the canvas
// never shows a second order. The layout's undo entry (rememberLayout, made just before) carries the order's undo: Cmd+Z puts back both.
function keepOrder(spots) {
  const pos = graphState.cam?.pos, cards = (viewModel().graph?.nodes ?? []).filter(n => n.kind === 'outcome' && !n.parked).flatMap(n => {
    const p = spots[n.id] ? { x: spots[n.id][0], y: spots[n.id][1] } : pos?.get(n.id);
    return p ? [{ key: n.key, x: p.x, y: p.y }] : [];
  });
  const edit = columnOrderEdit(laneOf(), cards, CARD.outcome / 2);
  if (!edit) return;
  const top = S.garr.undo.at(-1);
  if (top) top.order = edit.undo;
  return applyEdit(edit, 'Could not set the order', false);
}
export function undoEdit() {
  const u = S.gundo; if (!u) return;
  S.gundo = null;
  return applyEdit({ run: u.undo }, 'Could not undo', false);
}

// ---- The camera --------------------------------------------------------------------------------------------------------
// Pick a node and glide to it once the graph has drawn it.
export function flyKey(key) {
  const n = viewModel().graph.nodes.find(x => x.key === key); if (!n) return invalidate();
  replace({ ticket: key });
  afterPaint(() => flyTo(n.id));
}
// The beacon: the next node that asks you something, in turn, so pressing it again moves on.
export function flyNeeds() {
  const ask = viewModel().graph.nodes.filter(n => n.asks || n.stage === 'waiting');
  if (!ask.length) return;
  const at = ask.findIndex(n => n.key === S.r.ticket);
  const next = ask[(at + 1) % ask.length];
  S.gq = null; S.gshut = null; S.gclosed = {}; S.askCard = null; S.askOnly = next.kind === 'outcome' ? next.key : null; // like the badge: the question shows beside the card, with no pane over it
  flyKey(next.key);
}
// Find: a box over the graph; the highlighted match (the first, until an arrow key moves it) is one Enter away.
export function openFind() { S.gfind = S.gfind ?? ''; S.gfindAt = 0; invalidate(); byIdFocus('g-find'); }
// Picking a hit takes you to it: the card it sits in is flown to, and a ring marks the card, line, cell or row for a few seconds
// or until the next click. An outcome opens no pane; a ticket opens its outcome on the Tickets tab with its
// row in view. A hit this graph hides (Hide done, a finished outcome, another work stream) is shown first:
// its work stream opens and its outcome's card is kept on the graph (S.gshow).
export function findTo(key) {
  S.gfind = null; S.gfindAt = 0; S.gshow = null;
  S.gclosed = {}; S.askCard = null; S.askOnly = null; S.gq = null;
  S.findMark = key;
  const byOut = viewModel().outById ?? {}, path = pathTo(S.tv ?? [], key);
  const host = byOut[key] ? null : path.slice(0, -1).reverse().find(id => byOut[id]) ?? null; // the outcome whose table lists the ticket
  if (host) { S.gtab = 'tickets'; S.tfilter = 'all'; S.gshut = host; } // the pane shows it: no question box beside the card
  replace({ ticket: host, ...reveal(key) });
  const nodes = viewModel().graph.nodes, top = path.find(id => nodes.some(n => n.key === id)) ?? key;
  const node = nodes.find(n => n.key === top);
  if (node) afterPaint(() => flyTo(node.id));
  if (host) afterPaint(() => globalThis.document?.querySelector(`.gside [data-ticket="${globalThis.CSS?.escape?.(key) ?? key}"]`)?.scrollIntoView?.({ block: 'center' }));
  // The ring is drawn from S.findMark on every draw (draw.js drawMarks); it ends once, here, or on the next click.
  setTimeout(() => { if (S.findMark === key) { S.findMark = null; invalidate(); } }, FIND_RING_MS).unref?.();
}
export function endFindMark() { if (S.findMark != null) { S.findMark = null; invalidate(); } }
on('pointerdown', endFindMark);
// The route patch that brings a hidden hit onto the graph: out of an outcome's own graph, into the work stream of the top outcome
// it sits in, with that outcome's card kept. Nothing when the graph already draws it.
function reveal(key) {
  const vm = viewModel(), nodes = vm.graph.nodes, path = pathTo(S.tv ?? [], key);
  if (path.some(id => nodes.some(n => n.key === id))) return {};
  const o = vm.outById?.[path.find(id => vm.outById?.[id]) ?? key];
  if (!o) return {};
  S.gshow = o.id;
  return { id: null, ws: S.laneCfg?.lanes?.length ? rowOf(S.laneCfg, { lane: o.head?.lane ?? null }) : S.r.ws ?? null };
}
// ---- Previous and next question ---------------------------------------------------------------------------------------
// Browsing only: nothing here answers, skips or dismisses. Picks and notes are kept by ticket (S.pick, S.draft, S.noteOpen), so
// each question keeps its own. One walk for every view: the view model's openIds, or the card's own questions in a box its badge opened. `where`: 'box', 'pane' or 'page'.
export function stepAsk(from, by, where) {
  const vm = viewModel(), id = step(where === 'box' && vm.overlay ? vm.overlay.walk : vm.openIds, from, by);
  if (!id || id === from) return;
  S.sent = null;
  if (where === 'box') showInBox(id);
  else if (where === 'pane') showInPane(id);
  else showOnPage(id);
  afterDraw(() => { for (const el of globalThis.document?.querySelectorAll('.gside, .dec > .pane') ?? []) el.scrollTop = 0; }); // the new question reads from its top
}
// The outcome whose list holds the question: the one the model gave it, else the first that owns it (its own question included).
const outcomeOf = id => { const vm = viewModel(); return vm.asks.find(a => a.t.id === id)?.outcome?.id ?? vm.outs?.find(o => vm.ownAsks(o).some(a => a.t.id === id))?.id ?? null; };
// The card on the graph that stands for the question: its own, else the one that holds it.
function nodeOf(id) {
  const vm = viewModel(), by = vm.outById, nodes = vm.graph.nodes;
  return nodes.find(n => n.key === id) ?? nodes.find(n => by[n.key] && ownedIds(by[n.key], by).has(id)) ?? null;
}
function showOnPage(id) {
  if (S.r.view === 'needs') return go({ ticket: id });
  const vm = viewModel(), here_ = vm.outById[S.r.id];
  if (here_ && vm.ownAsks(here_).some(a => a.t.id === id)) return go({ ticket: id });
  const host = outcomeOf(id);
  return go(host ? { view: 'outcomes', id: host, tab: 'needs', ticket: id } : { view: 'needs', id: null, ticket: id });
}
function showInPane(id) {
  S.gq = id; S.gtab = 'needs'; S.askOnly = null;
  const vm = viewModel(), cur = vm.outById[S.r.ticket];
  if (cur && vm.paneAsks(cur).some(a => a.t.id === id)) return invalidate();
  const n = nodeOf(id), host = n && vm.outById[n.key] ? n.key : outcomeOf(id);
  if (!host) return go({ view: 'needs', id: null, ticket: id });
  S.gshut = host; // the pane shows it: no second copy in a box beside the card
  replace({ ticket: host });
  if (n) afterPaint(() => flyTo(n.id));
}
function showInBox(id) {
  S.gq = id;
  if (viewModel().overlay?.line.some(a => a.t.id === id)) return invalidate(); // the same card holds it
  if (!nodeOf(id)) replace({ id: null, ws: null, ticket: null }); // not on this level of the graph: the whole graph has it
  const n = nodeOf(id);
  if (!n) return go({ view: 'needs', id: null, ticket: id });
  S.gshut = null; S.askOnly = viewModel().outById[n.key] ? n.key : null; // the box alone, as the badge opens it
  flyKey(n.key);
}
register('gstep', ({ e, el, args }) => {
  e.preventDefault();
  const [by, ...id] = args;
  stepAsk(id.join(':'), +by, el.closest('.qnode') ? 'box' : el.closest('.gside') ? 'pane' : 'page');
});

// A card's question badge: the question opens beside its card; bring both into view.
export function onCardOpen({ id, ask }) {
  S.askOnly = S.askCard = ask ? id : null;
  if (ask) { S.gq = null; S.gshut = null; S.gclosed = {}; if (S.r.ticket === id) invalidate(); } // the same card: no address change brings the box back, so draw it
  if (ask) setTimeout(() => flyTo(`o:${id}`), GRAPH_FLY_DELAY_MS).unref?.();
}
// Every outcome's card, for the hover chain (a child outcome has no node of its own). A card's model is built once per view model,
// on the first hover that needs it, not again on every hover.
let cardsOf = { vm: null, models: new Map() };
export function cardModels() {
  const vm = viewModel();
  if (cardsOf.vm !== vm) cardsOf = { vm, models: new Map() };
  const { outById: by, place, ctx } = vm, m = cardsOf.models;
  return { get: id => { if (!by[id]) return undefined; if (!m.has(id)) m.set(id, cardModel(by[id], by, { place, ctx })); return m.get(id); } };
}
export function wireCards() { attachCards(() => cardModels()); }

// A cell or a child on a card is a link. On the graph a click opens it beside the card (the outcome pane, or the question
// alone for a question badge) and keeps the graph; elsewhere it follows its link. It listens first (capture): the card sits on
// the canvas, whose own press would take it as a pick.
export function onCardLink(e) {
  const a = e.target.closest?.('[data-oc-go]'); if (!a) return;
  e.stopPropagation(); closePops();
  if (S.r.view === 'graph' && justSigned()) return e.preventDefault(); // the second click of a double-click that put a sign on
  if (S.gsign && S.r.view === 'graph') { e.preventDefault(); const id = a.closest('.gn')?.dataset.id; return signPick(viewModel().graph?.nodes.find(n => n.id === id)); } // a cell or row of a card is the card
  if (S.r.view !== 'graph' || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  const id = e.target.closest('[data-ask-node]')?.dataset.askNode ?? a.dataset.kidId ?? decodeURIComponent(a.getAttribute('href').split('/').pop());
  // A cell that asks you opens its question in the pane of the card it sits in.
  const host = a.dataset.tk && viewModel().asks.some(x => x.t.id === id) ? a.closest('.oc')?.dataset.oc : null;
  if (host) return askInPane(host, id);
  onCardOpen({ id, ask: !!e.target.closest('.oc-badge.you, [data-ask-node]') }); // a question badge or chip: the question beside the card, no pane
  go({ view: 'graph', ws: a.dataset.ws ?? S.r.ws ?? null, id: null, ticket: id }); // data-ws: a row of another work stream's list opens in that stream
}
export function askInPane(outcome, id) {
  S.askOnly = null; S.gtab = 'needs'; S.gq = id; S.gshut = outcome;
  if (S.r.ticket === outcome) return invalidate();
  go({ view: 'graph', ws: S.r.ws ?? null, id: null, ticket: outcome });
}
on('click', onCardLink, { capture: true });
// Progress cells (a pane's head, the rail): a cell opens its own ticket, its question when it asks you. Beside the cells, the strip
// opens the tickets; a click beside them on a rail card stays the card's link.
register('gstrip', ({ e, arg, el }) => {
  const id = e.target.closest('[data-t]')?.dataset.t ?? null;
  if (!id && el.classList.contains('cells')) return false;
  e.preventDefault();
  const vm = viewModel(), asks = !!id && vm.asks.some(x => x.t.id === id);
  if (S.r.view === 'graph') {
    if (asks) askInPane(arg, id);
    else if (id) go({ view: 'graph', ws: S.r.ws ?? null, id: null, ticket: id });
    else { S.gtab = 'tickets'; invalidate(); }
    return;
  }
  const parent = vm.byId[id]?.parent;
  go({ view: 'outcomes', id: vm.outById[parent] ? parent : arg, tab: asks ? 'needs' : 'tickets', ticket: id });
});
on('pointerdown', e => { if (e.target.closest?.('[data-oc-go]')) e.stopPropagation(); }, { capture: true }); // the canvas does not start a pan or a link on it

// ---- Actions ---------------------------------------------------------------------------------------------------------------
register('gnums', () => { S.nums = !S.nums; keep(KEYS.cellNums, S.nums ? '1' : '0'); invalidate(); });
register('gmeters', () => { S.meterOn = !S.meterOn; keep(KEYS.meters, S.meterOn ? '1' : '0'); invalidate(); readMeters(); });
// What the drawn graph calls back (draw.js passes call('graph:...') so it imports no controller).
register('graph:pick', n => pickNode(n), 'call'); register('graph:open', n => openNode(n), 'call'); register('graph:link', l => linkNodes(l), 'call'); register('graph:unlink', l => unlinkNodes(l), 'call'); register('graph:order', m => orderNodes(m), 'call');
register('gundo', ({ e }) => { e?.preventDefault?.(); return undoEdit(); });
register('plan:pick', n => planPick(n), 'call'); register('plan:open', n => planOpen(n), 'call'); register('graph:arrange', (id, xy, z, into) => arrangeMove(id, xy, z, into), 'call'); register('graph:group', (sc, m, z) => arrangeGroup(sc, m, z), 'call');
// Edit layout: the mode, Reset layout, and each move kept in the saved layout as it is made (no Save step): in the engine for a work
// stream's graph (ctl/layout.js), else in this browser. The layout before each change goes on the graph level's undo list
// (rememberLayout), so each Cmd+Z takes one more back. The graph draws the cards where the layout says. Each undo entry names its
// level, since a group move, a frame and a note are kept outside the mode too.
const keepLayout = (scope, next, draw = drawNow, moved = null) => { rememberLayout(scope); writeSaved(scope, next(savedLayout(scope).saved), moved); draw(); }; // the drop frame shows the kept spot; Reset layout draws in the next frame
// into: the frame the card was dragged into, when the cards in it set it below them (a full frame grows to take it).
export function arrangeMove(id, xy, size, into = null) {
  if (!S.garr.on) return;
  const scope = S.garr.scope, { ws, frames } = savedLayout(scope);
  if (!ws || !String(id).startsWith('o:')) { keepLayout(scope, prev => ({ ...prev, [id]: xy }), drawNow, { [id]: size }); return; }
  // On a work stream's graph the drop may put the card in a frame or take it out (model/frames.js); a refused drop goes back.
  const v = asDrawn(scope, ws, frames), r = dropCard(id, xy, { frames: v.drawn, boxes: cardBoxes(size && { [id]: size }) }, into);
  if (r.err) return refuse(`Could not move the card: ${r.err}.`);
  const home = r.after[0] ?? (r.before.length ? null : v.drawn.find(f => f.members.includes(id))), o = v.off(home?.id);
  rememberLayout(scope);
  v.keep();
  for (const f of r.before) sendFrame(ws, f.id, v.back(f));
  writeSaved(scope, { ...savedLayout(scope).saved, [id]: [xy[0] - o.x, xy[1] - o.y] }, { [id]: size });
  for (const f of r.after) sendFrame(ws, f.id, v.back(f));
  keepOrder({ [id]: xy });
  drawNow();
}
// Several selected cards dropped together, at any time: one change, one Cmd+Z. moves: { id: [x, y] }.
export function arrangeGroup(scope, moves, sizes = null) {
  if (!scope || !Object.keys(moves).length) return;
  keepLayout(scope, prev => ({ ...prev, ...moves }), drawNow, sizes);
  if (savedLayout(scope).ws) keepOrder(moves);
}
// ---- Frames (look B): on a work stream's graph only --------
// Every outcome card on the graph now, as a box: the frame rules (model/frames.js) read it. sizes: { id: size } just measured.
// A frame edit is drawn again from the kept layout, also when it kept nothing new (a frame sized back to its cards) or the same
// refusal already shows: the canvas still holds what the drag drew.
const redraw = () => { const b = graphState.cam?.box; if (b) b._sig = null; drawNow(); };
const refuse = msg => { graphErr(msg); redraw(); };
// The frames as the graph draws them (graph/render.js): each fitted round its cards as they are now (fitFrames), then moved down for
// the room an open card, a note or a name takes (makeRoom). The frame rules judge these, with the cards where they are drawn, so a
// refusal names only what the edit would visibly touch. back: a frame as drawn, as it is kept (less the push down). keep: writes each
// frame kept taller than it is drawn (a card in it was open) at the height it is drawn at, its cards first at the size they are drawn
// at, since the engine judges the kept frames.
function asDrawn(scope, ws, frames) {
  const c = graphState.cam, size = c?.size ?? new Map(), { saved } = savedLayout(scope), fitted = fitFrames(frames, saved, size);
  const shown = id => c?.frames?.find(f => f.id === id), kept = id => fitted.find(f => f.id === id);
  const off = id => { const d = shown(id), k = kept(id); return d && k ? { x: d.x - k.x, y: d.y - k.y } : { x: 0, y: 0 }; };
  const short = fitted.filter((f, i) => f.h < frames[i].h);
  return {
    drawn: fitted.map(f => { const d = shown(f.id); return d ? { ...f, x: d.x, y: d.y, w: d.w, h: d.h } : f; }),
    off, kept,
    back: f => { const o = off(f.id); return { ...f, x: f.x - o.x, y: f.y - o.y }; },
    keep() {
      if (!short.length) return;
      writeSaved(scope, saved, Object.fromEntries(short.flatMap(f => f.members).filter(m => size.has(m)).map(m => [m, size.get(m)])));
      for (const f of short) sendFrame(ws, f.id, f);
    },
  };
}
function cardBoxes(sizes = null, other = false) { // other: the nodes that are no outcome card (the start node) in place of the cards
  const c = graphState.cam, out = new Map();
  for (const [id, p] of c?.pos ?? []) { const z = sizes?.[id] ?? c.size.get(id); if (String(id).startsWith('o:') !== other && z) out.set(id, { x: p.x, y: p.y, w: z.w, h: z.h }); }
  return out;
}
// Frame: a new frame fitted around the selected cards, at any time; its name is typed next. The cards' spots are kept first, since a
// frame's cards keep their stored spots in it.
export function newFrame() {
  const scope = gscope(), { ws, saved, frames } = savedLayout(scope);
  if (!ws) return;
  const ids = [...(graphState.cam?.box?._sel ?? [])].filter(id => String(id).startsWith('o:')), boxes = cardBoxes(), v = asDrawn(scope, ws, frames);
  const r = makeFrame(ids.filter(id => boxes.has(id)), { frames: v.drawn, boxes, others: cardBoxes(null, true) }, `f${Date.now().toString(36)}`);
  if (r.err) return refuse(`Could not make a frame: ${r.err}.`);
  const spots = r.spots ?? Object.fromEntries(r.frame.members.map(id => [id, [boxes.get(id).x, boxes.get(id).y]]));
  rememberLayout(scope);
  v.keep();
  writeSaved(scope, { ...saved, ...spots }, Object.fromEntries(r.frame.members.map(id => [id, boxes.get(id)])));
  sendFrame(ws, r.frame.id, r.frame);
  clearSelection();
  drawNow();
  focusAfterPaint(() => globalThis.document?.querySelector(`.gfr[data-frame="${r.frame.id}"] .gfr-t`));
}
// A frame dragged (dx, dy: its cards move with it) or sized by its edges (rect), in the Edit layout mode. A refused edit goes back.
export function editFrame({ id, dx = 0, dy = 0, rect = null, pick = false, snap = false }) {
  const scope = gscope(), { ws, saved, frames } = savedLayout(scope);
  if (!ws) return;
  if (pick) { S.gframe = id; return; } // drawn already (graph/input.js); the next draw keeps it
  if (snap) { // a double-click on an edge or corner: the frame takes the size of its cards, with the usual padding; no cards, no change
    const b = cardBoxes(), held = frames.find(f => f.id === id)?.members.map(k => b.get(k)).filter(Boolean) ?? [];
    if (!held.length) return;
    rect = fitOf(held);
  }
  const v = asDrawn(scope, ws, frames), ctx = { frames: v.drawn, boxes: cardBoxes() }, r = rect ? resizeFrame(id, rect, ctx) : moveFrame(id, dx, dy, ctx);
  if (r.err) return refuse(`Could not ${rect ? 'size' : 'move'} the frame: ${r.err}.`);
  // Judged as drawn, kept as the same change of the kept frame and the cards' kept spots.
  const f = v.back(r.frame), o = v.off(id);
  rememberLayout(scope);
  v.keep();
  // A frame moved with its cards is first written over both its spots: the engine checks each write, and the cards go one at a
  // time, so the frame is never smaller than its cards on the way. Then it is written at its new spot.
  if (r.spots) {
    const spots = Object.fromEntries(Object.entries(r.spots).map(([k, [x, y]]) => [k, saved[k] ? [saved[k][0] + dx, saved[k][1] + dy] : [x - o.x, y - o.y]]));
    sendFrame(ws, id, { ...f, ...union(v.kept(id), f) }); writeSaved(scope, { ...saved, ...spots });
  }
  sendFrame(ws, id, f);
  if (r.spots) keepOrder(r.spots);
  redraw();
}
// Remove frame: the frame goes; its cards stay where they are, now loose.
export function removeFrame(id) {
  const scope = gscope(), { ws } = savedLayout(scope);
  if (!ws) return;
  rememberLayout(scope);
  sendFrame(ws, id, null);
  drawNow();
}
// A frame's name, kept when it is typed (on change).
export function nameFrame(id, title) {
  const scope = gscope(), { ws, frames } = savedLayout(scope), f = frames.find(x => x.id === id);
  if (!ws || !f || f.title === title) return;
  rememberLayout(scope);
  sendFrame(ws, id, { ...f, title });
  invalidate();
}
// A frame name's text size (S, M, L or XL), picked beside its name, saved in the engine with the frame (Cmd+Z takes it back).
export function sizeFrame(id, sz) {
  const scope = gscope(), { ws, frames } = savedLayout(scope), f = frames.find(x => x.id === id);
  if (!ws || !f || textSize(f.size) === textSize(sz)) return;
  rememberLayout(scope);
  sendFrame(ws, id, { ...f, size: textSize(sz) });
  invalidate();
}
register('gframe', ({ e, args: [verb, id, sz] }) => {
  if (verb === 'new') return newFrame();
  if (verb === 'del' && id) { e.preventDefault(); return removeFrame(id); }
  if (verb === 'size' && id) { e.preventDefault(); return sizeFrame(id, sz); }
  return false;
});
register('gframe', ({ el }) => nameFrame(el.dataset.id, el.value.replace(/\s+/g, ' ').trim()), 'change');
// A frame's name is one line that wraps: Enter keeps it, and its sizer copies each key so the box grows with its lines (graph.css).
on('keydown', e => { if (e.key === 'Enter' && e.target.classList?.contains('gfr-t')) { e.preventDefault(); e.target.blur(); } });
on('input', e => { if (e.target.classList?.contains('gfr-t') && e.target.parentElement) e.target.parentElement.dataset.v = e.target.value; });
register('graph:frame', m => editFrame(m), 'call');
on('gzoom', () => redraw()); // a zoom settled: the graph makes room for notes and frame names at it (graph/camera.js)
// Grid and Snake (Edit layout): the selected cards, or the whole work stream when none is selected, laid out in rows. The order of the cards
// is never touched (no keepOrder), cards stay in their frames and the frames fit them, and one Cmd+Z takes the whole preset back.
export function layoutPreset(kind, scope) {
  const { ws, saved, frames } = savedLayout(scope);
  if (!ws || !S.garr.on || S.garr.scope !== scope) return;
  const v = asDrawn(scope, ws, frames), boxes = cardBoxes();
  const order = (viewModel().graph?.nodes ?? []).filter(n => n.kind === 'outcome').sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || String(a.key).localeCompare(String(b.key))).map(n => n.id);
  const r = presetLayout(kind, { order, boxes, frames: v.drawn, selected: [...(graphState.cam?.box?._sel ?? [])].filter(id => String(id).startsWith('o:')) });
  if (r.err) return refuse(`Could not lay out the cards: ${r.err}.`);
  rememberLayout(scope);
  v.keep();
  const home = new Map(v.drawn.flatMap(f => f.members.map(k => [k, f.id]))), next = { ...saved };
  for (const [k, [x, y]] of Object.entries(r.spots)) { const o = v.off(home.get(k)); next[k] = [x - o.x, y - o.y]; }
  const sizes = Object.fromEntries(Object.keys(r.spots).map(k => [k, boxes.get(k)]));
  for (const f of r.frames) sendFrame(ws, f.id, { ...f, ...union(v.kept(f.id), f) }); // each frame covers both places while its cards move, so it is never smaller than they are
  writeSaved(scope, next, sizes);
  for (const f of r.frames) sendFrame(ws, f.id, v.back(f));
  redraw();
}
// Reset layout: each moved card no frame holds goes back to its automatic spot; frames, the cards in them and notes stay.
const framedOnly = scope => prev => { const { frames } = savedLayout(scope); return Object.fromEntries(Object.entries(prev).filter(([id]) => frames.some(f => f.members.includes(id)))); };
register('garr', ({ arg, data }) => {
  const scope = data.scope;
  if (!scope) return false;
  if (arg === 'on') { S.gsign = false; S.garr = { scope, on: true, undo: S.garr.undo }; } // Edit layout ends the Stop sign mode
  else if (arg === 'off') return endArrange();
  else if (arg === 'grid' || arg === 'snake') return layoutPreset(arg, scope);
  else if (arg === 'reset') { if (S.garr.scope !== scope || !hasLayout(scope)) return; forgetPlaces(scope); return keepLayout(scope, framedOnly(scope), invalidate); }
  else return false;
  invalidate();
});
// The Edit layout button (pressed) and Esc end the mode. Each move is already kept, so nothing is written; Cmd+Z still takes them back.
export function endArrange() {
  if (!S.garr.on) return false;
  S.garr = { scope: null, on: false, undo: S.garr.undo }; S.gframe = null;
  invalidate(); return true;
}
// A note under an outcome card of a work stream's graph: Add a note (under the hovered card) or a double-click on a note opens it for
// typing in place; Enter or a click away keeps it (at most 80 characters, saved in the engine with the layout), and an empty one is
// removed. Esc drops what was typed.
export function openNote(id) {
  if (!id?.startsWith('o:') || S.gsign || !savedLayout(gscope()).ws) return;
  S.cnote = id; drawNow();
  focusAfterPaint(() => document.querySelector('.gnote-in'), { end: true });
}
export function keepNote(el) {
  const id = el?.dataset.note;
  if (!id || S.cnote !== id) return;
  S.cnote = null;
  const card = el.closest('.gn'), slip = el.closest('.gnote');
  writeNote(gscope(), id, el.value, { w: card?.offsetWidth || 0, h: slip?.offsetHeight || 0 });
  drawNow();
}
register('cnote', ({ e, data }) => { e.preventDefault(); openNote(data.id); });
// A note about the work stream, in its graph header: a click on it (or on Add note) opens it for typing in place; Enter keeps it,
// Esc drops what was typed, and an empty one is removed. A save the engine refuses keeps the text open with the reason under it.
export function openStreamNote(id) {
  const ws = savedLayout(gscope()).ws;
  if (!ws || S.r.view !== 'graph') return;
  S.snote = { id: id === 'new' ? nextStreamNoteId(S.layouts[ws].notes) : id, fresh: id === 'new' };
  drawNow();
  focusAfterPaint(() => document.querySelector('.sn-in'), { end: true });
}
export async function keepStreamNote(el) {
  const id = el?.dataset.snote, cur = S.snote;
  if (!id || cur?.id !== id) return;
  const ws = savedLayout(gscope()).ws, text = el.value;
  S.snote = null; // shut at once, so Enter and the click away save once
  const r = await writeStreamNote(ws, id, text);
  if (!r.ok) S.snote = { id, fresh: cur.fresh, text, err: r.why || 'The note was not saved.' };
  drawNow();
}
register('snote', ({ e, data }) => { e.preventDefault(); openStreamNote(data.id); });
on('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && e.target.classList?.contains('sn-in')) { e.preventDefault(); keepStreamNote(e.target); } });
on('focusout', e => { if (e.target.classList?.contains('sn-in')) keepStreamNote(e.target); });
// A kept note's text size (S, M, L or XL), picked under its card on hover.
export function sizeNote(id, sz) { writeNoteSize(gscope(), id, sz); invalidate(); }
register('nsize', ({ e, args: [sz], data }) => { e.preventDefault(); sizeNote(data.id, sz); });
register('graph:note', id => openNote(id), 'call');
on('keydown', e => { if (e.key === 'Enter' && e.target.classList?.contains('gnote-in')) { e.preventDefault(); keepNote(e.target); } });
on('focusout', e => { if (e.target.classList?.contains('gnote-in')) keepNote(e.target); });
on('pointerdown', e => { if (e.target.closest?.('.gnote.edit, .gnote.add, .tsz')) e.stopPropagation(); }, { capture: true }); // typing, adding or sizing never pans, picks or moves the card

// Cmd+Z on a graph takes back its last change, many steps back: a card move, a frame made, moved, sized, named or removed, a note
// kept, Reset layout, or the last line or order sent to the engine while its Undo shows. Each undo is written to the engine. While a
// note is being typed the key is the text box's own, so it takes back typing only (ctl/keys.js). Says whether there was a change,
// so the key falls through to the page when there was not.
export function undoGraph() {
  const m = S.garr.undo.at(-1), u = S.gundo;
  if (u && (!m || u.at > m.at)) { undoEdit(); return true; }
  if (!m) return false;
  S.garr.undo.pop();
  if (m.order) applyEdit({ run: m.order }, 'Could not undo', false);
  if (m.snap) { restoreLayout(streamOf(m.scope), m.snap, m.touched); if (m.nodes) writeLayout(local(), nodeScope(m.scope), m.nodes); } else writeSaved(m.scope ?? S.garr.scope, m.prev);
  invalidate(); return true;
}
// Hide done: kept per workstream, so each workstream's graph remembers its own choice.
register('ghidedone', () => { const w = S.r.ws ?? ''; const next = { ...S.hideDone }; if (next[w]) delete next[w]; else next[w] = true; S.hideDone = next; S.gshow = null; setJson(KEYS.hideDone, next); invalidate(); });
register('gask', ({ arg }) => { if (arg !== 'close') return false; S.gshut = S.r.ticket; invalidate(); }); // the box is closed for this card; a click on the badge or the card opens it again
register('gnote', ({ arg, el }) => { // No Skip: a question is answered, never passed over.
  S.noteOpen[arg] = true; const sc = el.closest('.qnode') ? '.qnode' : '.dec'; invalidate();
  focusAfterPaint(() => document.querySelector(`${sc} .qnote`));
});
register('gfit', () => fitAll());
register('gfind', () => openFind());
register('gfly', ({ arg }) => findTo(arg));
register('gq', ({ e, arg }) => { e.preventDefault(); S.gtab = 'needs'; S.gq = arg; invalidate(); }); // a question link in the graph's pane switches the pane in place, the graph stays behind
register('gfull', ({ e, arg: id }) => { // Full page, in the graph: the graph's own question pane opens wide over the graph with this question, never another tab
  e.preventDefault();
  // The outcome that holds the question: the one already open only when it does, else the one the question belongs to.
  const vm = viewModel(), here_ = vm.outs?.find(x => x.id === S.r.ticket);
  const o = here_ && vm.paneAsks(here_).some(a => a.t.id === id) ? here_ : vm.outById?.[outcomeOf(id)];
  S.askOnly = null; S.gtab = 'needs'; S.gq = id; S.gshut = S.r.ticket;
  if (o && o.id !== S.r.ticket) return replace({ ticket: o.id });
  invalidate();
});
register('gcopy', ({ el }) => { // the button says Copied for a moment (S.copied, drawn by the view)
  const t = el.closest('.qcmd')?.querySelector('code')?.textContent ?? ''; navigator.clipboard?.writeText(t);
  S.copied = t; invalidate();
  setTimeout(() => { if (S.copied === t) { S.copied = null; invalidate(); } }, COPIED_MS).unref?.();
});
register('gtab', ({ e, arg }) => { e.preventDefault(); S.gtab = arg; invalidate(); });
register('report', ({ e, arg }) => { if (arg !== 'again' || !S.reportOpen) return false; e.preventDefault(); readReport(S.reportOpen); }); // Read again, after a failed read
register('gside', ({ e, arg }) => { if (arg !== 'close') return false; e.preventDefault(); go({ ticket: null }); });

// Find on the graph: each letter narrows the matches and starts the highlight on the first; Up and Down move it; Enter picks it.
on('input', e => { if (e.target.id === 'g-find') { S.gfind = e.target.value; S.gfindAt = 0; invalidate(); readFound(S.gfind); } });
export function findKey(e) {
  if (e.target.id !== 'g-find') return;
  const hits = viewModel().hits, by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (by) { e.preventDefault(); S.gfindAt = Math.max(0, Math.min(Math.min(hits.length, FIND_ROWS) - 1, (S.gfindAt ?? 0) + by)); return invalidate(); }
  if (e.key !== 'Enter') return;
  e.preventDefault(); const h = hits[S.gfindAt] ?? hits[0]; if (h) findTo(h.key);
}
on('keydown', findKey);

// The work stream list closes on a pick, on a click outside its card and on Escape. A pause or a slot change in it leaves it open.
const wsOpen = () => globalThis.document?.querySelector('.wsdd[open]') ?? null;
on('click', e => { const d = wsOpen(); if (d && (!e.target.closest?.('.wssw') || e.target.closest('.wslist .wsn, .gh'))) d.open = false; });
on('keydown', e => { const d = wsOpen(); if (d && e.key === 'Escape') { d.open = false; d.querySelector('summary').focus(); } });

// A phone has no hover: the first tap on a wait handle shows its summary under the card, the second tap on the same handle opens that stream.
// Any other tap puts the summary away. A pointer that hovers opens the stream at once, as the link does.
const noHover = () => !!globalThis.matchMedia?.('(hover: none)').matches;
on('click', e => {
  const h = e.target.closest?.('.gh'), href = h?.getAttribute?.('href') ?? null;
  if (h && noHover() && S.ghTap !== href) { e.preventDefault(); S.ghTap = href; return invalidate(); }
  if (S.ghTap) { S.ghTap = null; invalidate(); }
});
