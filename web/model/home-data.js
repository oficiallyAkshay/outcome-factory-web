// What the Home page draws, built from the live board or from sample data (?demo). Pure: every input comes in as an argument.
// D = { streams, places, hours, add, work, asks, paused, empty, units, credit, unitsPlan, creditPlan, pace }.
// Hours come from home-plan.js, the usage lines from usage-plan.js, the pace from pace.js. Every number is derived from the
// streams and the places, so parts always sum to the whole.
import { homePlan } from './home-plan.js';
import { unitsAhead, creditAhead } from './usage-plan.js';
import { wsName } from './words.js';
import { freeLine } from '../slot-cells.js';

const H = 36e5;

// ---- Sample data ----------------------------------------------------------------------------------------------------------------
// run: the stretches it works with no answer from you, as clock hours from now; a gap between two is a wait for the work named in `after`
// (it ends when that workstream's work ends). at: slots busy in them. asks: its own open questions, askHours what they hold.
// heldBy: the workstream whose question holds heldHours of this one. signs: the stop signs that hold work in it (one is enough for the scan to draw Remove the sign).
export const DEMO = [
  { id: 'iphone-app', name: 'iPhone app', n: 8, slots: 4, used: 4, at: 4, run: [[0, 31]], asks: 1, askHours: 9, signs: [{ id: 'OF-60', title: 'A habit tracker on iPhone with a home-screen widget' }] },
  { id: 'storefront', name: 'Storefront', n: 8, slots: 4, used: 4, at: 4, run: [[0, 18]], asks: 2, askHours: 10 },
  { id: 'open-source', name: 'Open source', n: 6, slots: 3, used: 3, at: 3, run: [[0, 10], [18, 30]], after: 'storefront', asks: 0 },
  { id: 'customer-mail', name: 'Customer mail', n: 3, slots: 2, used: 2, at: 2, run: [[0, 6]], asks: 0, heldBy: 'storefront', heldHours: 12 },
  { id: 'reports', name: 'Reports', n: 4, slots: 2, used: 1, at: 1, run: [[0, 3], [6, 24]], after: 'customer-mail', asks: 1, askHours: 8 },
  { id: 'website', name: 'Website', n: 3, slots: 1, used: 0, at: 1, run: [[0, 9]], asks: 0, paused: true },
].map(s => ({ ...s, peak: s.paused ? 0 : s.at, hours: s.run.at(-1)[1], work: s.at * s.run.reduce((n, [x, y]) => n + y - x, 0),
  waits: s.run.slice(1).map(([x], i) => ({ from: s.run[i][1], to: x, after: s.after })), signs: s.signs ?? [], ideas: 0, desc: '',
  held: [...(s.askHours ? [{ from: s.id, hours: s.askHours }] : []), ...(s.heldBy ? [{ from: s.heldBy, hours: s.heldHours }] : [])] }));
// The slots by machine; each busy slot names its workstream, how long its run has gone (minutes) and its outcome.
export const DEMO_PLACES = [
  { id: 'local', name: 'This Mac', slots: [['iphone-app', 42, 'Sign in with a passkey'], ['iphone-app', 8, 'Widget for the lock screen']] },
  { id: 'remote', name: 'Mac mini', slots: [['iphone-app', 71, 'Works with no signal'], ['iphone-app', 23, 'Share a list with family'], ['storefront', 55, 'Checkout in one tap'], ['storefront', 12, 'Returns without an email'], ['open-source', 96, 'Install in under a minute'], ['open-source', 31, 'Docs answer the top ten questions'], ['customer-mail', 17, 'Refund replies in an hour'], ['reports', 64, 'Monday sales summary']] },
  { id: 'burst', name: 'Railway', slots: [['storefront', 38, 'Product pages load at once'], ['storefront', 5, 'Gift cards'], ['open-source', 49, 'First release on Homebrew'], ['customer-mail', 26, 'Late parcels get a note first'], null, null] },
];

// A workstream has room for work when it runs dry well before the factory does (under half its hours) or has fewer tickets than slots.
// Its slots are partly idle on its own tickets (`chain`) when it has tickets to spare but never fills them at once: they wait on each other.
export function marked(streams, hours) {
  return streams.map(s => {
    const live = !s.paused && s.slots > 0, short = live && s.n < s.slots;
    return { ...s, room: short || (live && hours > 0 && s.hours < hours / 2), chain: live && !short && s.peak < s.slots };
  });
}
// The open work in hours, split once: runs without you, held by questions, paused, held by something stopped. They add up to `all`.
const split = (running, asks, paused, stopped) => ({ running, asks, paused, stopped, all: running + asks + paused + stopped });
export function demoData(now = Date.now()) {
  const on = DEMO.filter(s => !s.paused), max = f => Math.max(...on.map(f)), hours = max(s => s.hours), work = on.reduce((n, s) => n + s.work, 0);
  return { demo: true, streams: marked(DEMO, hours), by: split(work, on.reduce((n, s) => n + s.held.reduce((m, a) => m + a.hours, 0), 0), DEMO.filter(s => s.paused).reduce((n, s) => n + s.work, 0), 3), places: DEMO_PLACES, hours, dry: hours, add: max(s => s.hours + s.held.reduce((n, a) => n + a.hours, 0)) - hours, work,
    asks: on.reduce((n, s) => n + s.asks, 0), paused: false, empty: false, ...demoUsage(on, now) };
}
function demoUsage(on, now) {
  const day = 24 * H, spans = on.flatMap(s => s.run.flatMap(([x, y]) => Array.from({ length: s.at }, () => [x, y])));
  const units = { left: 412, total: 600, accounts: [[38, 1.2], [55, 1.2], [71, 3.9], [80, 5.1], [84, 5.8], [84, 6.5]].map(([left, d]) => ({ left, resetsAt: now + d * day })) };
  const credit = { usd: 610, keys: [[78, 1.4], [112, 9], [170, 18], [250, 24]].map(([usd, d]) => ({ usd, nextAt: now + d * day })) };
  return { units, credit, unitsPlan: unitsAhead(units, spans, now), creditPlan: creditAhead(credit, now), pace: { added: 3.1, done: 2.8, addedN: 1, doneN: 0.9, hours: 168, cells: 12.8, slots: 22, capacity: 4.8125, ratio: 3.1 / 4.8125 } };
}

// ---- The live board -------------------------------------------------------------------------------------------------------------
// This Mac's slots as set: a hot Mac fills fewer for a while, so its row count is not the setting.
export const localSet = cells => cells?.heat?.slots?.local?.settings ?? cells?.local?.length ?? 0;
// The lines between rows that an outcome holds up: the page reads them from the open outcomes' own links (model/home-plan.js), so the graph and Home agree.
// A pair the engine's own waits already draw (a pause after the other stream, or a proof that bends into it) gets no second line.
const dropDrawn = (list, streams) => (list ?? []).filter(h => { const s = streams.find(x => x.id === h.to); return s && streams.some(x => x.id === h.from) && !s.waits.some(w => w.after === h.from || (w.proof && w.proof.lane === h.from)); });
let heldMemo = { tickets: null, minute: null, list: [] };
function ownHolds(i, lanes) {
  const minute = Math.floor(i.now / 6e4);
  if (heldMemo.tickets !== i.tickets || heldMemo.minute !== minute) {
    const list = i.tickets ? homePlan(i.tickets, { asking: i.asking ?? new Set(), now: i.now, total: 1, lanes: lanes.map(l => ({ id: l.id, slots: l.slots, off: l.mode ? l.mode === 'off' : l.slots === 0 })) }).holdLines : [];
    heldMemo = { tickets: i.tickets, minute, list };
  }
  return heldMemo.list;
}
// The slots of each machine, from GET /api/cells; each busy one names its workstream, its minutes and its outcome.
export function livePlaces({ cells, meters, tickets, now }) {
  if (!cells) return [];
  const byTicket = new Map((tickets ?? []).map(t => [t.id, t]));
  const one = c => { const id = c?.ticket ?? c?.run?.ticket ?? null; if (!id) return null; const t = byTicket.get(id), o = byTicket.get(t?.parent), since = c.since ?? c.started ?? c.run?.started ?? c.run?.since; return [t?.lane ?? '', since ? Math.max(0, Math.round((now - (typeof since === 'number' ? since : Date.parse(since))) / 6e4)) : null, o?.title ?? t?.title ?? id]; };
  const fill = (list, n) => { const on = (list ?? []).map(one).filter(Boolean); return [...on, ...Array.from({ length: Math.max(0, n - on.length) }, () => null)]; };
  // The engine's reason for each free slot of a machine, in slot order (cells.free: { kind, code, why }), as the header strip says it.
  // A held slot says its cause, never the word Paused: that is the whole factory's state.
  const heldWords = t => { const w = t.replace(/^Paused until (.+?): the machine was full$/, 'Full until $1').replace(/^Until (.+?): the machine was full$/, 'Full until $1').replace(/^Paused until /, 'Until ').replace(/^Paused:\s*/, ''); return w.charAt(0).toUpperCase() + w.slice(1); };
  const reasons = id => (Array.isArray(cells.free) ? cells.free : []).filter(e => e && typeof e.why === 'string' && e.why && (e.kind ?? e.slot) === id).map(e => ({ code: e.code, line: heldWords(freeLine(e, cells)) }));
  const withWhy = p => ({ ...p, why: (r => p.slots.map(x => (x ? null : r.shift() ?? null)))(reasons(p.id)) });
  const L = cells.limits ?? {}, out = [{ id: 'local', name: 'This Mac', slots: fill(cells['local'], localSet(cells)) }];
  if (Number.isInteger(L.remote) || cells.remote?.length) out.push({ id: 'remote', name: meters?.remote?.name ?? 'Other machine', slots: fill(cells.remote, L.remote ?? cells.remote.length) });
  if (Number.isInteger(L.burst)) out.push({ id: 'burst', name: 'Railway', slots: fill(cells.burstCells, L.burst), max: L.maxCells });
  return out.map(withWhy);
}
// ?block=a:b plays the queue as if all work of the first workstream waited for all open work of the second. It changes nothing.
export function whatIf(tickets, block) {
  const [late, first] = (block ?? '').split(':'); if (!first) return tickets;
  const open = t => t.intent === 'open' && t.stage !== 'done' && (t.job === 'build' || t.job === 'review'), before = tickets.filter(t => t.lane === first && open(t)).map(t => t.id);
  return tickets.map(t => (t.lane === late && open(t) ? { ...t, blockers: [...(t.blockers ?? []), ...before] } : t));
}
let memo = { key: null, plan: null };
// i: { tickets, asking (Set of ticket ids), laneCfg, cells, meters, pace, tally, now, paused, slots, block, first }. first: an object the page keeps, which holds the slots at its opening.
// The page's own copy of the plan, kept for the what-ifs (slots, block) and for an engine with no GET /api/throughput; the live Home draws throughputData.
// tally: the workstream tally of model/home.js (its signs and idea counts). slots: ?slots=N, what if the factory had N slots; no setting changes.
export function liveData(i) {
  const lanes = i.laneCfg?.lanes, now = i.now;
  if (!i.tickets || !lanes || !i.cells) return null;
  const places = livePlaces(i), total = Number(i.slots) || places.reduce((n, p) => n + p.slots.length, 0), asking = i.asking ?? new Set(),
    own = l => (l.mode ? l.mode === 'off' : l.slots === 0);
  const tickets = whatIf(i.tickets, i.block), key = [i.tickets, i.asking, i.block, JSON.stringify([total, lanes.map(l => [l.id, l.slots, l.mode])]), Math.floor(now / 6e4)]; // proof times move with the minute
  // The slots when the page opened (kept in i.first, the page's own record): once a count changes, the usage chart also draws what those would give.
  const set = [total, lanes.map(l => [l.id, l.slots])], first = (i.first ? (i.first.set ??= set) : set);
  if (!memo.key || key.some((k, n) => k !== memo.key[n]) || memo.first !== first) {
    const plan = homePlan(tickets, { asking, now, total: Math.max(1, total), lanes: lanes.map(l => ({ id: l.id, slots: l.slots, off: own(l) })) });
    const was = JSON.stringify(set) === JSON.stringify(first) ? null : homePlan(tickets, { asking, now, total: Math.max(1, first[0]), lanes: lanes.map(l => ({ id: l.id, slots: new Map(first[1]).get(l.id) ?? l.slots, off: own(l) })) }).spans;
    memo = { key, first, plan, was };
  }
  const p = memo.plan, hoursAhead = Math.max(168, p.hours * 1.1);
  const asked = new Map(), meters = i.meters, tally = new Map((i.tally ?? []).map(s => [s.id, s]));
  for (const t of i.tickets) if (asking.has(t.id)) asked.set(t.lane, (asked.get(t.lane) ?? 0) + 1);
  const streams = marked(p.streams.map((s, n) => ({ id: s.id, n: s.n, peak: s.peak, name: wsName(s.id), desc: lanes[n].description ?? '', slots: lanes[n].slots, max: Math.max(lanes[n].slots, i.laneCfg.cap ?? 40), used: lanes[n].used, run: s.run, waits: s.waits, held: s.asks, hours: s.hours, work: s.work,
    asks: asked.get(s.id) ?? 0, paused: s.off, signs: tally.get(s.id)?.signs ?? [], ideas: tally.get(s.id)?.ideas ?? 0 })), p.dry ?? p.hours);
  return { demo: false, streams, holds: dropDrawn(p.holdLines, streams), by: { ...split(p.work, p.freed, p.parked.paused, p.parked.stopped), problems: p.problems ?? [] }, places, hours: p.hours, dry: p.dry, add: p.add, freed: p.freed, work: p.work, asks: asking.size, paused: !!i.paused, empty: !i.tally?.length, units: meters?.units?.accounts ? meters.units : null,
    credit: Number.isFinite(meters?.credit?.usd) ? meters.credit : null, unitsPlan: unitsAhead(meters?.units, p.spans, now, hoursAhead), unitsWas: memo.was ? unitsAhead(meters?.units, memo.was, now, hoursAhead) : null, creditPlan: creditAhead(meters?.credit, now),
    pace: i.pace ? { ...i.pace, slots: total } : null };
}

// ---- From the engine's one read (GET /api/throughput) -----------------------------------------------------------------------------
// The figures arrive worked out: the page draws them and holds no plan of its own, except what ?slots=N and ?block=a:b need (liveData).
// i: { tp (the throughput answer), first (the page's record of its opening), laneCfg, cells, meters, tally, asking (Set), tickets (only to name a slot's outcome), now, paused }.
export function throughputData(i) {
  const lanes = i.laneCfg?.lanes, tp = i.tp;
  if (!tp?.streams || !tp.factory || !lanes || !i.cells) return null;
  // The usage line at the slots of the page's opening, kept in i.first: once a count changes, the chart also draws that line (the engine's, as it was).
  const places = livePlaces({ cells: i.cells, meters: i.meters, tickets: i.tickets, now: i.now }), set = JSON.stringify([places.map(p => p.slots.length), lanes.map(l => [l.id, l.slots])]), first = i.first ?? {};
  first.set ??= set; first.units ??= tp.factory.units ?? null;
  const was = first.set === set ? null : first.units;
  const by = new Map(lanes.map(l => [l.id, l])), tally = new Map((i.tally ?? []).map(s => [s.id, s])), f = tp.factory, meters = i.meters;
  const streams = marked(tp.streams.filter(s => by.has(s.id)).map(s => ({ id: s.id, n: s.n, peak: s.peak, name: wsName(s.id), desc: by.get(s.id).description ?? '', slots: by.get(s.id).slots ?? s.slots, max: Math.max(by.get(s.id).slots ?? s.slots, i.laneCfg.cap ?? 40), used: s.used,
    run: s.run, waits: s.waits, held: (s.holds ?? []).map(h => ({ from: h.from, hours: h.hours })), hours: s.hours, work: s.work, asks: tally.get(s.id)?.asks ?? 0, paused: by.get(s.id).mode ? by.get(s.id).mode === 'off' : !!s.off, // the page's own lane mode, so a click shows before the engine's figures are read again
    signs: tally.get(s.id)?.signs ?? [], ideas: tally.get(s.id)?.ideas ?? 0 })), f.dry ?? f.hours);
  return { demo: false, streams, holds: dropDrawn(ownHolds(i, lanes), streams), by: f.parked ? split(f.work, f.freed, f.parked.paused, f.parked.stopped) : null, places, hours: f.hours, dry: f.dry, add: f.add, freed: f.freed, work: f.work, asks: i.asking?.size ?? 0,
    paused: !!tp.paused || !!i.paused, empty: !i.tally?.length, units: meters?.units?.accounts ? meters.units : null, credit: Number.isFinite(meters?.credit?.usd) ? meters.credit : null,
    unitsPlan: f.units ?? null, unitsWas: was, creditPlan: f.credit ?? null, pace: f.pace ?? null };
}
// The times of the figures, as the engine gives them: `at` (when the answer was made) and `sources` ([{ id, label, at, next }], `next` a time in ms,
// or null when the figure changes with the board and updates on the next change). The page makes none up.
// -> { at, next, sources } with only the sources whose own times differ from the page's.
export function whenOf(tp) {
  if (!tp || !Number.isFinite(tp.at)) return null;
  const list = (Array.isArray(tp.sources) ? tp.sources : []).filter(s => s && Number.isFinite(s.at)).map(s => ({ id: s.id, label: s.label ?? s.id, at: s.at, next: Number.isFinite(s.next) ? s.next : null }));
  const nexts = list.map(s => s.next).filter(n => n != null), next = nexts.length ? Math.min(...nexts) : null;
  return { at: tp.at, next, sources: list.filter(s => s.at !== tp.at || s.next !== next) };
}
// ?slots=N and ?block=a:b play the queue on the page's own plan.
export const isWhatIf = q => !!(q?.get?.('slots') || q?.get?.('block'));
// A slot change shown at once: the machine's count in the cells answer, as if the engine had kept it.
export function withSlots(cells, id, n) {
  if (!cells) return cells;
  if (id !== 'local') return { ...cells, limits: { ...(cells.limits ?? {}), [id]: n } };
  const heat = cells.heat ?? {}, slots = heat.slots ?? {};
  return { ...cells, heat: { ...heat, slots: { ...slots, local: { ...(slots['local'] ?? {}), settings: n } } } };
}
