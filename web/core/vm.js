// The view model: everything the renderers need, worked out from S ONCE per draw (audit A2, A4, ST6, SM4).
//   viewModel(S) returns one object. Its parts are computed the first time they are read and kept, so a draw that never shows the
//   graph never builds the graph's data, and a draw that shows it builds it once however many parts of the page ask.
//   It is memoized: the same object comes back until the store's version changes (any invalidate() or derive()), or one of the
//   model's inputs is replaced, or the small ui fingerprint changes. A new object is a new `now`.
//   vm.key is the signature of everything that changes what you see (the tickets, runs, lanes, checks, "why" sentences, question
//   rows, stats, config, notices ...). load() compares it to skip a redraw when nothing changed; it is not a hand-picked list of
//   fields: anything the renderers read from the model is in it.
// Rules: pure of the DOM, the clock (vm.now is the one time of the build) and storage. Only S in, a plain object out.
import { S, version } from './store.js';
import { asks, openQuestion, askShown } from '../model/questions.js';
import { PLANTED_OUTCOME, withPlantedLane } from '../model/chat-plant.js';
import { isPutOff } from '../model/not-now.js';
import { settings } from '../model/owner-settings.js';
import { ownedIds } from '../model/tree.js';
import { graphData } from '../model/graph-data.js';
import { posOf } from '../model/lists.js';
import { summary, runOrder, findTickets } from '../model/tickets.js';
import { slotWait } from '../model/lanes.js';
import { waitsAt } from '../model/machine-wait.js';
import { urgentFixes } from '../model/urgent.js';

// The typical claim-to-done time: the median of the last ten timed tickets, so one slow or instant ticket does not move every finish time.
const typicalMs = c => { const ms = [...(c?.last5?.ms ?? []), ...(c?.prev5?.ms ?? [])].filter(Number.isFinite).sort((a, b) => a - b); return ms.length >= 3 ? ms[ms.length >> 1] : null; };
export const counts = { builds: 0, graph: 0, asks: 0, derives: 0, orders: 0 }; // for the tests: how often each costly part was built

// ---- The key's cheap signature (L8) -------------------------------------------------------------------------------------
// The key used to stringify the whole model on every load. Each object is signed once, by identity (a WeakMap), and an array or a map
// of them joins those signatures, so a read that brought back the same tickets, details and checks signs only what is new. This holds
// because the page replaces a value when it changes (S.detail[id] = d, S.ci[id] = c) and never edits one in place.
// A signature is a short fingerprint of the object's content, walked with no text built: the old signature was the whole JSON of the
// object, so a board of 6,400 tickets with their text built tens of megabytes of strings on every read, and kept them for as long as the list lived.
const signed = new WeakMap();
function fingerprint(v) {
  let a = 0x811c9dc5, b = 0x1b873593;
  const mix = c => { a = Math.imul(a ^ c, 16777619); b = (Math.imul(b + c, 0x85ebca6b) ^ (b >>> 13)) | 0; };
  const text = s => { for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i)); };
  const num = n => { mix(n & 0xffff); mix((n >>> 16) & 0xffff); };
  const walk = x => {
    if (x === null || typeof x !== 'object') {
      if (typeof x === 'string') { mix(115); num(x.length); text(x); } else if (x !== undefined && typeof x !== 'function') { mix(112); text(String(x)); mix(59); }
      return;
    }
    if (Array.isArray(x)) { mix(91); for (const y of x) { if (y === undefined || typeof y === 'function') mix(110); else walk(y); } mix(93); return; }
    mix(123);
    for (const k in x) { if (!Object.prototype.hasOwnProperty.call(x, k)) continue; const y = x[k]; if (y === undefined || typeof y === 'function') continue; mix(107); num(k.length); text(k); walk(y); }
    mix(125);
  };
  walk(v);
  return `#${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}
function sign(v) {
  if (typeof v === 'string') return v;
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'u';
  let k = signed.get(v);
  if (k === undefined) { k = fingerprint(v); signed.set(v, k); }
  return k;
}
// A map the page edits in place (S.detail, S.why, S.ci ...) is signed by its values, never as one cached object.
const signMap = m => (m ? Object.keys(m).map(k => `${k}:${sign(m[k])}`).join(',') : 'u');

// A part that is worked out on first read and kept.
function lazy(o, parts) {
  for (const [name, fn] of Object.entries(parts)) {
    let done = false, v;
    Object.defineProperty(o, name, { enumerable: true, get() { if (!done) { v = fn(o); done = true; } return v; } });
  }
  return o;
}

// Which tickets, runs and answers each outcome has, found once per outcome per build.
function perOutcome(s) {
  const runs = new Map();
  return { runsOf: o => { if (!o) return []; let r = runs.get(o.id); if (!r) { const ids = new Set(o.kids.map(k => k.id)); r = s.runs.filter(x => ids.has(x.ticket)); runs.set(o.id, r); } return r; } };
}

// A to-do ticket's place in line: its place in the run order of its whole workstream (model/tickets.js runOrder).
// Built again only when the tickets, the engine's next list or the lanes are new: a view model is made for each store version, and a version
// for an answer, a hover or a stream message leaves these three as they were.
// The map of outcomes and the slot answer are the same object while the outcomes, the lanes and the stats are: the card models are kept by them.
let outsMemo = { outs: null, map: null };
// The ticket map is kept while the list of tickets is the same one: a version for an answer, a hover or a stream message leaves the list as it was.
let byIdMemo = { tv: null, map: null };
const byIdOf = tv => (byIdMemo.map && byIdMemo.tv === tv ? byIdMemo.map : (byIdMemo = { tv, map: Object.fromEntries((tv ?? []).map(t => [t.id, t])) }).map);
const outByIdOf = outs => (outsMemo.map && outsMemo.outs === outs ? outsMemo.map : (outsMemo = { outs, map: Object.fromEntries((outs ?? []).map(o => [o.id, o])) }).map);
// A write to the lanes (a slot count, a pause) makes a new laneCfg, but the cards hold only what these two read from it. The slot answer
// stays the same function while it gives the same words for every lane, and the run order stays while the lane ids and the catch-all are
// the same, so a click on a stepper or a stop sign never builds every card and the whole order again before its first frame.
let waitMemo = { laneCfg: null, stats: null, fn: null, sig: null };
const slotWaitOf = (laneCfg, stats) => {
  if (waitMemo.fn && waitMemo.laneCfg === laneCfg && waitMemo.stats === stats) return waitMemo.fn;
  const sig = JSON.stringify([null, ...(laneCfg?.lanes ?? []).map(l => l.id)].map(id => slotWait(laneCfg, id, stats)));
  const same = waitMemo.fn && waitMemo.sig === sig;
  waitMemo = { laneCfg, stats, sig, fn: same ? waitMemo.fn : lane => slotWait(laneCfg, lane, stats) };
  return waitMemo.fn;
};
// Each Mac's slots, and how many tickets wait for it. The same object while it says the same, so the cards are kept.
let machMemo = { tv: null, from: null, sig: null, out: null };
const machinesNow = (tv, from) => {
  if (machMemo.tv === tv && machMemo.from === from) return machMemo.out;
  const waits = { local: 0, remote: 0 };
  for (const t of tv ?? []) if (t.explain && (t.stage === 'held' || t.stage === 'waiting')) for (const k of waitsAt(t.explain)) if (k in waits) waits[k]++;
  const out = { ...from, waits }, sig = JSON.stringify(out);
  machMemo = { tv, from, sig, out: machMemo.sig === sig ? machMemo.out : out };
  return machMemo.out;
};
let placeMemo = { tv: null, next: null, laneCfg: null, shape: null, out: null };
const shapeOf = laneCfg => (laneCfg?.lanes ? JSON.stringify(laneCfg.lanes.map(l => [l.id, !!l.catchAll])) : null);
const placeOf = s => {
  const shape = shapeOf(s.laneCfg);
  if (placeMemo.out && placeMemo.tv === s.tv && placeMemo.next === s.next && placeMemo.shape === shape && (shape !== null || placeMemo.laneCfg === s.laneCfg)) return placeMemo.out;
  return (placeMemo = { tv: s.tv, next: s.next, laneCfg: s.laneCfg, shape, out: (counts.orders++, runOrder(s.tv ?? [], s.next, s.laneCfg)) }).out;
};

export function buildViewModel(s) {
  counts.builds++;
  const now = Date.now();
  const vm = { now, loaded: !!s.tickets, tv: s.tv, outs: s.outs, detail: s.sending ? { ...s.detail, [s.sending.t.id]: s.sending.d } : s.detail, runs: s.runs, ci: s.ci, why: s.why, metrics: s.metrics, lanes: s.lanes ?? [], laneCfg: s.laneCfg, next: s.next,
    stats: s.stats, config: s.config, meters: s.meters, meterHist: s.meterHist, roles: s.roles, integrations: s.integrations, lessons: s.lessons, qrows: s.qrows, ...perOutcome(s),
    // What the page knows that an outcome does not: the open questions, the answers being read, a paused factory.
    // slotWait: why a ticket marked in progress with no job waits for a slot (model/lanes.js), null when one is free.
    ctx: { asking: s.asking, reading: s.reading, ci: s.ci, paused: !!(s.config?.paused ?? s.stats?.paused), slotWait: slotWaitOf(s.laneCfg, s.stats), machines: machinesNow(s.tv, s.machines), get urgent() { return vm.urgent; } },
    avgMs: typicalMs(s.stats?.claim_to_done) ?? s.stats?.claim_to_done?.last5?.avg_ms ?? null, slotsTotal: s.stats?.slots?.total ?? null };
  return lazy(vm, {
    // The ticket and outcome maps are built when a page reads them (a read of 6,400 tickets made about 2 MB of map for the Home page that never asks).
    byId: () => byIdOf(s.tv), outById: () => outByIdOf(s.outs),
    sheetCtx: () => ({ byId: vm.byId, lanes: vm.lanes, next: s.next, slots: s.stats?.slots ?? null }), // what a ticket's "why" sentence needs
    // What changes what you see (SM4): one string over the model, so load() redraws for a check, a "why", a question row, a stat.
    key: () => [s.tv, s.runs, s.lanes, s.laneCfg, s.next, signMap(s.detail), signMap(s.waitWhy), signMap(s.why), signMap(s.ci), signMap(s.metrics), s.stats?.slots, s.stats?.heat ?? null, s.stats?.paused ?? null, s.stats?.machine ?? null, vm.avgMs,
      s.config, s.qrows, s.roles, s.integrations, s.lessons, s.gmsg, s.gundo?.id ?? null, s.live].map(sign).join('|'),
    // The open questions, oldest first, with their outcome.
    // A ticket answered here that still reads waiting with no open question is not drawn as a question (its body is raw text):
    // the engine has the answer and moves it on. The one being sent keeps the question as it was drawn (s.sending).
    asks: () => {
      counts.asks++; if (!s.tv || !s.outs) return [];
      const h = s.sending, tv = h ? [...s.tv.filter(t => t.id !== h.t.id), h.t] : s.tv;
      const cmds = settings()['cards.commands'] === true;
      return asks(tv, vm.detail, s.outs).filter(a => (a.q || !s.answered.some(x => x.id === a.t.id)) && !isPutOff(s.preview, a.t.id, a.q, cmds));
    },
    // What you answered on this page: 'pending' until the engine has read the answer and the question closed.
    answered: () => s.answered.map(x => {
      const t = s.tv?.find(k => k.id === x.id), q = openQuestion(s.detail[x.id]?.entries ?? []);
      return { ...x, stage: t?.stage, pending: !!q && q.round === x.round };
    }).filter(x => x.id !== s.sending?.t.id && !(x.stage === 'waiting' && !x.pending && openQuestion(s.detail[x.id]?.entries ?? []))), // a follow-up question puts it back in the list
    // The questions Previous and Next (and k, j) walk: every open one not answered on this page, oldest first.
    openIds: () => vm.asks.map(a => a.t.id).filter(id => !vm.answered.some(x => x.id === id)),
    place: () => placeOf(s),
    // The urgent fixes the engine runs first (tracker priority 1), and what each went ahead of: null when none runs, so no look draws.
    urgent: () => (s.tv?.some(t => t.priority === 1) ? urgentFixes(s.tv, { after: vm.place, next: s.next, laneCfg: s.laneCfg, stats: s.stats, typicalMs: vm.avgMs }) : null),
    needsN: () => (s.tv ? s.tv.filter(t => t.stage === 'waiting').length : 0),
    slots: () => (s.tickets ? summary(s.tickets, s.lanesRaw ?? [], s.stats, now) : null),
    // The all-outcomes graph's data: outcomes as cards, or (with tickets) each outcome as a frame holding its tickets.
    graph: () => {
      counts.graph++;
      // The press's graph shows every lane, so a saved work stream never hides its planted card.
      return graphData(s.outs ?? [], { place: vm.place, filter: s.gfilter, hideDone: !!s.hideDone[s.r.ws ?? ''], show: s.gshow, now, nest: s.gnest, lanes: withPlantedLane(s.laneCfg, s.chatPlant), ws: s.chatPlant ? null : s.r.ws ?? null, ctx: vm.ctx });
    },
    // The Plan tab draws the same graph component, focused on the open outcome.
    planGraph: () => (s.outs && s.r.id ? graphData(s.outs, { focus: s.r.id, now, ctx: vm.ctx }) : null),
    // Find: every ticket and outcome at every depth, not only the cards drawn; all of them, so the box can say how many it does not show.
    hits: () => findTickets(s.tv ?? [], s.gfind ?? '', Infinity, { ws: s.r.ws ?? null, lanes: s.laneCfg?.lanes?.length ? s.laneCfg : null }),
    // The graph's one pause: the open workstream's lane, or every lane when the graph shows all of them.
    pause: () => {
      const lanes = s.laneCfg?.lanes ?? []; if (!lanes.length) return null;
      if (s.config?.paused ?? s.stats?.paused) return { id: 'factory', off: true, label: 'workstream', factory: true }; // the engine's own pause: no lane runs
      const one = s.r.ws && lanes.find(l => l.id === s.r.ws);
      if (one) return { id: one.id, off: one.mode === 'off', label: 'workstream' };
      const off = lanes.every(l => l.mode === 'off');
      return { id: off ? 'resume' : 'pause', off, label: 'all workstreams', all: true };
    },
    // The question that opens beside the picked node, when it asks you: { n, a, id, line, pos } or null. A card that holds outcomes asks for the questions of everything under it and its own, oldest first.
    overlay: () => {
      if (s.r.view !== 'graph' || !s.outs) return null;
      const gn = vm.graph.nodes;
      let n = s.r.ticket && gn.find(x => x.key === s.r.ticket);
      // A child outcome is a row inside its compound card, not a card: its own question opens beside the card that holds it, and only its own tickets' questions list.
      if (!n && s.r.ticket && vm.outById[s.r.ticket]) { const host = gn.find(x => x.kind === 'outcome' && vm.outById[x.key] && ownedIds(vm.outById[x.key], vm.outById).has(s.r.ticket)); n = host && { ...host, key: s.r.ticket }; }
      if (!n && !s.r.ticket && s.chatPlant) n = gn.find(x => x.key === PLANTED_OUTCOME); // the chat press opens the graph with no card picked: its planted question opens beside its card
      if (!n) return null;
      const owned = n.kind === 'outcome' ? new Set([...ownedIds(vm.outById[n.key] ?? { id: n.key, kids: [] }, vm.outById), n.key]) : null;
      const line = owned ? vm.asks.filter(x => owned.has(x.t.id)) : n.stage === 'waiting' ? vm.asks.filter(x => x.t.id === n.key) : [];
      const a = askShown(line, { closed: s.gclosed, shut: s.gshut === n.key, first: s.gq }); // first: the question Find, a link or Previous/Next named, shown before the oldest
      if (!a) return null;
      // Opened from the card's question badge: Previous, Next and the count cover that card's questions only; else every open question.
      const walk = s.askCard === n.key ? line.map(x => x.t.id).filter(id => vm.openIds.includes(id)) : vm.openIds;
      return { n, a, id: a.t.id, line, walk, pos: posOf(walk, a.t.id) };
    },
    // The graph's options that come from the model (the page adds its own state: notices, the open sheet).
    graphView: () => {
      const selO = s.r.ticket ? (s.outs ?? []).find(o => o.id === s.r.ticket) ?? null : null;
      return { selO };
    },
  });
}

// The open questions of an outcome and of everything under it (its own question is one of them): ownAsks(o), and paneAsks(o),
// the ones its Needs you tab still asks (the ones answered this visit are left out). Kept per outcome per build.
function withPaneAsks(vm) {
  const own = new Map(), pane = new Map();
  vm.ownAsks = o => {
    let r = own.get(o.id);
    if (!r) { const owned = ownedIds(o, vm.outById); r = vm.asks.filter(a => owned.has(a.t.id) || a.t.id === o.id); own.set(o.id, r); }
    return r;
  };
  vm.paneAsks = o => {
    let r = pane.get(o.id);
    if (!r) { r = vm.ownAsks(o).filter(a => !vm.answered.some(x => x.id === a.t.id)); pane.set(o.id, r); }
    return r;
  };
  return vm;
}

// ---- The memo ---------------------------------------------------------------------------------------------------------
// The small ui fingerprint: the parts of the page you control that the view model reads. A change here is a new view model
// even when no invalidate() was said (a test, or a handler that reads before it asks for the draw).
const uiKey = s => JSON.stringify([s.r, s.gfilter, s.hideDone, s.gshow, s.gnest, s.gfind, s.gclosed, s.gshut, s.askOnly, s.askCard, s.gq, s.answered, s.sending?.t.id ?? null, s.reading?.size ?? 0, s.asking?.size ?? null]);
const inputs = s => [s, s.tv, s.outs, s.runs, s.detail, s.config, s.stats, s.asking, s.laneCfg, s.next, s.reading];
let memo = null;
export function viewModel(s = S) {
  const v = version(), ins = inputs(s), uk = uiKey(s);
  if (memo && memo.v === v && memo.uk === uk && memo.ins.every((x, i) => x === ins[i])) return memo.vm;
  const vm = withPaneAsks(buildViewModel(s));
  memo = { v, uk, ins, vm };
  return vm;
}
