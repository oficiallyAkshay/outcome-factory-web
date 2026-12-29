// The lane layout of the all-outcomes graph. Rows are lanes (a repository or team filter with fixed slots). Inside a
// row, the lane's outcomes are a node graph: an outcome sits right of what it waits on, and outcomes with no wire
// sit in a loose band below. There are no columns: one outcome waits on another only through a blocker.
// Everything here decides and is pure (data in, data out), so a plain test reaches it; web/graph/lanes.js draws the plan.
import { wsName } from './words.js';

export const GEO = { HEADW: 176, COLW: 268, PADX: 24, PADY: 20, ROWGAP: 0, MIN_ROW: 112, POOL_H: 88 };

const int = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.trunc(Number(v)) : d);

// ---- Reading the engine ---------------------------------------------------------------------------------
// GET /api/lanes answers either the old list of job lanes (an array) or the lane model { key, lanes, pools }.
// The old shape feeds the old Setup cards; the new one feeds the graph and the lane editor. Anything else is no model.
export function normalizeLanes(v) {
  if (Array.isArray(v)) return { legacy: v, cfg: null };
  if (!v || typeof v !== 'object' || !Array.isArray(v.lanes)) return { legacy: [], cfg: null };
  const cfg = {
    key: v.key === 'team' ? 'team' : 'repo',
    lanes: v.lanes.map(l => ({ id: String(l.id), ...(String(l.name ?? '').trim() ? { name: String(l.name).trim() } : {}),
      values: (l.values ?? []).map(String), slots: int(l.slots, 0), used: int(l.used, 0), ...(l.mode ? { mode: String(l.mode) } : {}), ...(l.description ? { description: String(l.description) } : {}), ...(l.catchAll ? { catchAll: true } : {}) })),
    pools: (v.pools ?? []).map(p => ({ id: String(p.id), jobs: (p.jobs ?? []).map(String), slots: int(p.slots, 0), used: int(p.used, 0) })),
    total: int(v.total, null), cap: int(v.cap, null), // the slots the scheduler uses now (under the Settings total when hot) and the machine total
  };
  // The old Setup cards and the rail's slot marks read { id, max, running }: the same lanes, in their words.
  const legacy = cfg.lanes.map(l => ({ id: l.id, min: 0, max: l.slots, running: l.used, mode: 'live', jobs: [], outcomes: [] }));
  return { legacy, cfg };
}

// ---- The owner's order of the work streams (PUT /api/lanes/order { ids }) ---------------------------------------------------
// The engine lists the lanes in the saved order, so Home and the graph's picker both draw them as GET /api/lanes gives them.
// The lanes in the order of ids; a lane ids does not name keeps its place after the named ones.
export const inOrder = (cfg, ids) => {
  if (!cfg?.lanes || !ids) return cfg;
  const at = new Map(ids.map((id, i) => [id, i])), pos = l => at.get(l.id) ?? at.size;
  return { ...cfg, lanes: [...cfg.lanes].sort((a, b) => pos(a) - pos(b)) };
};
// Every lane id, after the shown lane `id` moves to place `to` among the shown ones (Home leaves empty streams out):
// a lane that is not shown keeps its place in the list.
export function moveIn(all, shown, id, to) {
  const on = new Set(shown), rest = shown.filter(x => x !== id);
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id);
  return all.map(x => (on.has(x) ? rest.shift() : x));
}

// The slots the factory may use now: stats.slots.total (this Mac and the other machine) plus slots.burst (the Railway limit while a
// burst is open). The bar, the stream graph's title and the reasons a ticket waits all use this one sum; Settings keeps the total alone.
export const slotSum = s => (Number.isInteger(s?.total) ? s.total + (Number.isInteger(s.burst) && s.burst > 0 ? s.burst : 0) : null);

// ---- One stream's slots --------------------------------------------------------------------------------
// What a work stream's graph shows of its slots: used of its count, the count it may set (0 to the machine total), and, when the
// factory holds it below its count, how many it can use and why. The engine decides heat and the totals; this only compares them.
// stats: GET /api/stats ({ slots: { used }, heat: { reason, total, settings } }).
export function streamSlots(cfg, id, stats = null) {
  const l = cfg?.lanes?.find(x => x.id === id); if (!l) return null;
  const total = slotSum(stats?.slots) ?? cfg.total, busy = stats?.slots?.used, hot = stats?.heat?.reason === 'hot';
  const max = Math.max(l.slots, cfg.cap ?? total ?? l.slots);
  const out = { id: l.id, used: l.used, slots: l.slots, max, can: l.slots, held: '', note: '' };
  if (!l.slots) return { ...out, held: 'No slots: its work waits until it has one', note: 'no slots, its work waits' };
  const n = k => `${k} ${k === 1 ? 'slot' : 'slots'}`;
  const capped = Number.isInteger(total) && total < l.slots;
  const free = Number.isInteger(total) && Number.isInteger(busy) ? Math.max(0, total - busy) : null;
  // What can run now: its count, under the factory's total (heat lowers it), under its own jobs plus the factory's free slots.
  // Jobs already running always count, even past a total that heat just lowered.
  const can = Math.max(Math.min(l.used, l.slots), Math.min(l.slots, capped ? total : l.slots, free == null ? l.slots : l.used + free));
  if (can >= l.slots) return out;
  const others = Math.max(0, (busy ?? 0) - l.used), full = free != null && l.used + free < (capped ? total : l.slots);
  const why = full ? (hot ? `Mac is hot, ${free ? `${busy} of ${total}` : `all ${total}`} in use` : `other streams use ${others} of ${total}`)
    : hot ? `Mac is hot, the factory runs ${total}` : `the factory has ${n(total)}`;
  return { ...out, can, note: why, held: `Can use ${can} of ${l.slots}: ${why}` };
}

// Why a ticket marked in progress with no job running waits: the reason no slot is free for it, from the factory's
// slots first, then its stream's; null when one is free, so it waits to restart. lane: the ticket's lane (or its outcome's).
export function slotWait(cfg, lane, stats = null) {
  const total = slotSum(stats?.slots) ?? cfg?.total, busy = stats?.slots?.used;
  if (Number.isInteger(total) && Number.isInteger(busy) && busy >= total)
    return stats?.heat?.reason === 'hot' ? `Mac is hot: the factory runs ${total} ${total === 1 ? 'slot' : 'slots'}, all in use` : `All ${total} of the factory’s slots are in use`;
  const id = cfg?.lanes?.length ? rowOf(cfg, { lane }) : null, ss = id ? streamSlots(cfg, id, stats) : null;
  if (!ss || ss.used < ss.can) return null;
  return ss.held || `All ${ss.slots} of ${wsName(ss.id)}’s slots are in use`;
}

// ---- The model ------------------------------------------------------------------------------------------
// The row an outcome sits in: its own lane, else the catch-all lane. With no catch-all it sits in none and is not drawn: the
// engine names it in an alarm instead.
export const rowOf = (cfg, item) => (cfg.lanes.some(l => l.id === item.lane) ? item.lane : cfg.lanes.find(l => l.catchAll)?.id ?? null);
const orderOf = item => (Number.isFinite(Number(item.order)) && item.order !== null && item.order !== undefined ? Number(item.order) : Infinity);
const byOrder = (a, b) => orderOf(a) - orderOf(b) || String(a.key ?? a.id).localeCompare(String(b.key ?? b.id));

// items: [{ id, key, lane, order }]. Rows follow the engine's lane order; each row lists its outcomes in order.
export function laneModel(cfg, items = []) {
  const rows = cfg.lanes.map(l => ({ id: l.id, values: l.values ?? [], slots: l.slots, used: l.used, catchAll: !!l.catchAll, list: [] }));
  const at = new Map(rows.map(r => [r.id, r]));
  for (const it of items) at.get(rowOf(cfg, it))?.list.push(it);
  for (const r of rows) { r.ids = r.list.sort(byOrder).map(it => it.id); delete r.list; }
  return { key: cfg.key, rows, pools: cfg.pools ?? [], where: new Map(rows.flatMap((r, ri) => r.ids.map(id => [id, { row: ri }]))) };
}

// ---- Geometry -------------------------------------------------------------------------------------------
// layout(ids) places one lane's outcomes as a node graph and returns Map id -> { x, y } (any origin); the page
// passes the same flow layout the one-outcome graph uses. Each row is as tall as its graph, and the rows stack.
export function planLanes(model, size, layout) {
  const { HEADW, PADX, PADY, MIN_ROW, POOL_H } = GEO;
  const pos = new Map(), rows = [];
  let y = 0, right = HEADW;
  model.rows.forEach(r => {
    const at = r.ids.length ? layout(r.ids) : new Map();
    const pts = [...at].filter(([id]) => size.has(id));
    const x0 = pts.length ? Math.min(...pts.map(([, p]) => p.x)) : 0, y0 = pts.length ? Math.min(...pts.map(([, p]) => p.y)) : 0;
    let bottom = 0;
    for (const [id, p] of pts) {
      const s = size.get(id), x = HEADW + PADX + p.x - x0, top = y + PADY + p.y - y0;
      pos.set(id, { x, y: top });
      right = Math.max(right, x + s.w);
      bottom = Math.max(bottom, top + s.h - y);
    }
    const h = Math.max(MIN_ROW, bottom + PADY);
    rows.push({ id: r.id, y, h });
    y += h;
  });
  const width = right + PADX;
  const pools = model.pools.length ? { y, h: POOL_H } : null;
  const height = y + (pools ? POOL_H : 0);
  return { pos, rows, pools, box: [0, 0, width, height], width, height };
}
