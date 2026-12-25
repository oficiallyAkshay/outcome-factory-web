// The plan page's data functions: pure, no clock (now comes in as an option), no markup. The view is web/views/plan.js.
import { DAY, dur, clock } from './words.js';
import { runEndWord } from './runs.js';
import { STAGE_WORD } from './cells.js';
import { ticketFace } from './graph-data.js';

export const num = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
// ---- Geometry --------------------------------------------------------------------------------------------

const SIZE = { w: 220, h: 70, gx: 56, gy: 12, stubH: 40, stubGap: 10, grid: 16, head: 26, region: 28 };

// Flow order for stages: what is done, then what is in flight, then what is next, then what stopped.
const GROUP = { done: 0, running: 1, waiting: 1, held: 1, ready: 2, new: 2, stopped: 3 };
const GROUP_LABEL = ['done', 'running', 'ready', 'stopped'].map(k => STAGE_WORD[k]);
const WITHIN = { waiting: 0, running: 1, held: 2, ready: 3, new: 4, done: 5, stopped: 6 };
const flow = (a, b) => (GROUP[a.stage] ?? 2) - (GROUP[b.stage] ?? 2) || (WITHIN[a.stage] ?? 9) - (WITHIN[b.stage] ?? 9) || (b.rank ?? 0) - (a.rank ?? 0) || num(a.id, b.id);

// layoutPlan: tickets with a blocker edge inside the outcome form a left-to-right graph (column = longest chain
// of blockers); outside blockers become stubs in column 0; tickets with no inside edge wrap into a grid by stage.
export function layoutPlan(kids = [], { byId = {}, maxStubs = 12 } = {}) {
  const { w: W, h: H, gx: GX, gy: GY, stubH, stubGap, grid: GG, head, region } = SIZE;
  const by = new Map(kids.map(k => [k.id, k]));
  const inner = k => (k.blockers ?? []).filter(b => by.has(b) && b !== k.id);
  const outer = k => (k.blockers ?? []).filter(b => !by.has(b));

  // inside edges, and who depends on whom
  const deps = new Map(kids.map(k => [k.id, []]));
  for (const k of kids) for (const b of inner(k)) deps.get(b).push(k.id);

  // depth: longest chain of inside blockers; a cycle is cut where it closes
  const depth = new Map();
  const visit = (id, path) => {
    if (depth.has(id)) return depth.get(id);
    if (path.has(id)) return 0;
    path.add(id);
    const d = Math.max(-1, ...inner(by.get(id)).map(b => visit(b, path))) + 1;
    path.delete(id);
    depth.set(id, d);
    return d;
  };
  kids.forEach(k => visit(k.id, new Set()));

  const linked = kids.filter(k => inner(k).length || deps.get(k.id).length);
  const alone = kids.filter(k => !inner(k).length && !deps.get(k.id).length).sort(flow);
  const edgeIn = []; // inside edges that run forward (cycle-closing ones are dropped)
  for (const k of linked) for (const b of inner(k)) if (depth.get(b) < depth.get(k.id)) edgeIn.push({ from: b, to: k.id });

  // outside blockers of linked tickets
  const extCount = new Map();
  for (const k of linked) for (const b of outer(k)) extCount.set(b, (extCount.get(b) ?? 0) + 1);
  let extIds = [...extCount.keys()].sort((a, b) => extCount.get(b) - extCount.get(a) || num(a, b));
  const hidden = new Set(extIds.slice(maxStubs));
  extIds = extIds.slice(0, maxStubs);
  const hasStubs = extIds.length > 0;
  const colOf = id => depth.get(id) + (hasStubs ? 1 : 0);

  // columns, ordered to cut crossings: start in flow order, then sweep by the mean position of neighbours
  const nCols = linked.length ? Math.max(...linked.map(k => depth.get(k.id))) + 1 : 0;
  const cols = Array.from({ length: nCols }, () => []);
  linked.slice().sort(flow).forEach(k => cols[depth.get(k.id)].push(k.id));
  const ups = new Map(linked.map(k => [k.id, []]));
  for (const e of edgeIn) ups.get(e.to).push(e.from);
  const downs = new Map(linked.map(k => [k.id, []]));
  for (const e of edgeIn) downs.get(e.from).push(e.to);
  const frac = new Map();
  const note = () => cols.forEach(c => c.forEach((id, i) => frac.set(id, (i + .5) / c.length)));
  const sweep = (c, nb) => {
    const key = id => { const ns = nb.get(id).filter(n => frac.has(n)); return ns.length ? ns.reduce((s, n) => s + frac.get(n), 0) / ns.length : frac.get(id); };
    const keyed = c.map((id, i) => ({ id, i, k: key(id) }));
    keyed.sort((a, b) => a.k - b.k || a.i - b.i);
    return keyed.map(x => x.id);
  };
  note();
  for (let pass = 0; pass < 3; pass++) {
    if (pass % 2 === 0) for (let c = 1; c < nCols; c++) { cols[c] = sweep(cols[c], ups); note(); }
    else for (let c = nCols - 2; c >= 0; c--) { cols[c] = sweep(cols[c], downs); note(); }
  }

  const nodes = [], pos = new Map();
  const rowsMax = Math.max(0, ...cols.map(c => c.length));
  const pitch = H + GY;
  cols.forEach((c, ci) => {
    const off = ((rowsMax - c.length) * pitch) / 2;
    c.forEach((id, row) => {
      const n = { t: by.get(id), col: colOf(id), row, x: colOf(id) * (W + GX), y: Math.round(off + row * pitch), w: W, h: H, region: 'chain' };
      nodes.push(n); pos.set(id, n);
    });
  });

  // stubs: one per outside blocker, near the middle of what depends on it
  const stubs = [], edges = edgeIn.map(e => ({ ...e }));
  if (hasStubs) {
    const want = new Map(extIds.map(id => [id, []]));
    let more = 0; const moreTo = new Set();
    for (const k of linked) for (const b of outer(k)) {
      if (want.has(b)) want.get(b).push(pos.get(k.id));
      else { moreTo.add(k.id); }
    }
    more = hidden.size;
    const list = extIds.map(id => ({ id, want: want.get(id) }));
    if (more) list.push({ id: '__more', more, want: [...moreTo].map(id => pos.get(id)) });
    for (const s of list) s.cy = s.want.reduce((a, n) => a + n.y + n.h / 2, 0) / Math.max(1, s.want.length);
    list.sort((a, b) => a.cy - b.cy);
    let y = 0;
    for (const s of list) {
      y = Math.max(y, Math.round(s.cy - stubH / 2));
      const t = s.id === '__more' ? null : (byId[s.id] ?? null);
      stubs.push({ id: s.id, t, more: s.more, x: 0, y, w: W, h: stubH, ext: true });
      y += stubH + stubGap;
      for (const n of s.want) edges.push({ from: s.id, to: n.t.id, external: true });
    }
  }

  let chainH = Math.max(0, ...nodes.map(n => n.y + n.h), ...stubs.map(s => s.y + s.h));
  const chainW = Math.max(0, ...nodes.map(n => n.x + n.w), ...stubs.map(s => s.x + s.w));

  // the grid of tickets on their own
  const gridCols = alone.length ? Math.max(2, Math.min(4, Math.ceil(Math.sqrt(alone.length * 1.8)))) : 0;
  const groups = [];
  let y = chainH;
  if (alone.length) {
    // One heading for the tickets on their own; stage headings under it only when they span more than one stage.
    const used = GROUP_LABEL.map((_, g) => alone.some(k => (GROUP[k.stage] ?? 2) === g));
    const split = used.filter(Boolean).length > 1;
    if (linked.length) { y += region; groups.push({ kind: 'region', label: 'On their own', n: alone.length, x: 0, y }); y += head; }
    for (let g = 0; g < GROUP_LABEL.length; g++) {
      const ks = alone.filter(k => (GROUP[k.stage] ?? 2) === g);
      if (!ks.length) continue;
      if (split || !linked.length) { groups.push({ kind: 'stage', label: GROUP_LABEL[g], n: ks.length, x: 0, y }); y += head; }
      ks.forEach((t, i) => {
        const col = i % gridCols, row = Math.floor(i / gridCols);
        nodes.push({ t, col, row, x: col * (W + GG), y: y + row * pitch, w: W, h: H, region: 'alone', group: g });
      });
      y += Math.ceil(ks.length / gridCols) * pitch + 8;
    }
    y -= 8 + GY;
  }
  const width = Math.max(chainW, alone.length ? gridCols * (W + GG) - GG : 0);
  const height = Math.max(chainH, y);
  const deepest = linked.length ? nCols : 0;
  return { nodes, stubs, edges, groups, width, height, depth: deepest, linked: linked.length, alone: alone.length };
}

// ---- Swim lanes ------------------------------------------------------------------------------------------

// Rows for the calendar: one per engine lane that ran something in the window, each run a bar on the time axis,
// overlapping runs in one lane stacked into sub-rows. Tickets that ask the owner get one more row, from when they began to wait.
// Positions are fractions (0..1) of the window.
export function swimlanes(kids = [], runs = [], { now, days = 7, lanes = [] } = {}) {
  const from = now - days * DAY, span = days * DAY, min = span * 0.004;
  const by = new Map(kids.map(k => [k.id, k]));
  const mine = runs.filter(r => by.has(r.ticket) && (r.ended ?? now) > from && r.started <= now);
  const names = [...new Set(mine.map(r => r.lane ?? 'no lane'))];
  const order = lanes.map(l => l.id);
  names.sort((a, b) => (order.indexOf(a) < 0 ? 1e9 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 1e9 : order.indexOf(b)) || num(a, b));
  const rows = names.map(lane => {
    const bars = mine.filter(r => (r.lane ?? 'no lane') === lane).sort((a, b) => a.started - b.started).map(r => {
      const a = Math.max(r.started, from), b = Math.min(r.ended ?? now, now), t = by.get(r.ticket);
      return { run: r, t, a, b, left: (a - from) / span, width: Math.max(b - a, min) / span, state: r.state, running: r.ended == null,
        title: `${t?.id ?? r.ticket} ${t?.title ?? ''} · ${runEndWord(r)} · ${r.ended ? dur(Math.max(0, r.ended - r.started)) : `since ${clock(r.started)}`}` };
    });
    const free = []; // end of the last bar in each sub-row
    for (const bar of bars) {
      let s = free.findIndex(e => e <= bar.a);
      if (s < 0) s = free.length;
      free[s] = bar.a + Math.max(bar.b - bar.a, min);
      bar.sub = s;
    }
    const max = lanes.find(l => l.id === lane)?.max ?? null;
    return { kind: 'lane', lane, max, subrows: Math.max(1, free.length), bars, count: bars.length };
  });
  const asks = kids.filter(k => k.stage === 'waiting').map(t => {
    const at = Math.min(Math.max(t.updated ?? now, from), now);
    return { t, at, left: (at - from) / span, title: `${t.id} ${t.title ?? ''} · Needs you since ${clock(t.updated ?? now)}` };
  }).sort((a, b) => a.at - b.at);
  if (asks.length) rows.push({ kind: 'asks', lane: 'Needs you', max: null, subrows: 1, bars: [], asks, count: asks.length });
  return rows;
}

// ---- Forecast -------------------------------------------------------------------------------------------

// When the rest of the work happens, ahead of now. Each open ticket runs for about the recent average (claim to done), as many
// at once as the slots allow, each only after what it waits on. A ticket that asks you stops the clock for itself and for all
// that waits behind it: those cannot be dated until you answer. A hand step is known ahead to come to you: its date is when it
// reaches you. Failed tickets need a retry and are not dated.
export function forecast(kids = [], { now, avg = 15 * 60e3, slots = 2, live = new Set(), runs = [] } = {}) {
  const by = new Map(kids.map(k => [k.id, k]));
  const handOf = k => ticketFace(k).kind === 'hand';
  const open = kids.filter(k => k.stage !== 'done');
  const kind = new Map();
  for (const k of open) kind.set(k.id, k.stage === 'waiting' ? 'ask' : k.stage === 'stopped' ? 'stopped' : handOf(k) && k.stage !== 'running' ? 'will-ask' : k.stage === 'running' || k.stage === 'held' ? 'running' : 'queued');
  // Held: waits (down a chain) on a question, a hand step, a stopped ticket, or an open ticket outside this outcome.
  const why = new Map();
  const holdOf = (id, seen = new Set()) => {
    if (why.has(id)) return why.get(id);
    if (seen.has(id)) return null; seen.add(id);
    let r = null;
    for (const b of by.get(id)?.blockers ?? []) {
      const t = by.get(b);
      if (!t) { r ??= { by: b, kind: 'outside' }; continue; }
      if (t.stage === 'done') continue;
      const kb = kind.get(b);
      if (kb === 'ask' || kb === 'will-ask' || kb === 'stopped') { r = { by: b, kind: kb === 'stopped' ? 'stopped' : 'you' }; break; }
      const up = holdOf(b, seen); if (up) { r = up; break; }
    }
    why.set(id, r); return r;
  };
  for (const k of open) if (['queued', 'running'].includes(kind.get(k.id)) && k.stage !== 'running') { const h = holdOf(k.id); if (h) kind.set(k.id, h.kind === 'you' ? 'after-you' : h.kind === 'stopped' ? 'after-stop' : 'outside'); }
  // Schedule what can be dated: running first (the rest of its average), then queued and hand steps as their waits clear.
  const end = new Map(), start = new Map();
  const lanes = Array.from({ length: Math.max(1, slots) }, () => now);
  for (const k of open.filter(k => kind.get(k.id) === 'running')) {
    const r = runs.find(x => x.ticket === k.id && x.ended == null);
    const left = Math.max(avg * .2, avg - (r ? now - r.started : 0));
    lanes.sort((a, b) => a - b); start.set(k.id, now); end.set(k.id, lanes[0] = now + left);
  }
  let todo = open.filter(k => ['queued', 'will-ask'].includes(kind.get(k.id)));
  for (let guard = 0; todo.length && guard < 500; guard++) {
    const ready = todo.filter(k => (k.blockers ?? []).every(b => !by.has(b) || by.get(b).stage === 'done' || end.has(b)));
    if (!ready.length) break;
    const k = ready.sort((a, b) => Math.max(0, ...(a.blockers ?? []).map(x => end.get(x) ?? 0)) - Math.max(0, ...(b.blockers ?? []).map(x => end.get(x) ?? 0)) || (b.rank ?? 0) - (a.rank ?? 0))[0];
    const after = Math.max(now, ...(k.blockers ?? []).map(x => end.get(x) ?? 0));
    if (kind.get(k.id) === 'will-ask') { start.set(k.id, after); } // reaches you then; no slot, no end
    else { lanes.sort((a, b) => a - b); const at = Math.max(after, lanes[0]); start.set(k.id, at); end.set(k.id, lanes[0] = at + avg); }
    todo = todo.filter(x => x !== k);
  }
  const rows = open.map(k => ({ t: k, kind: kind.get(k.id), a: start.get(k.id) ?? null, b: end.get(k.id) ?? null, by: why.get(k.id)?.by ?? null }));
  const ORDER = { running: 0, ask: 1, queued: 2, 'will-ask': 2, 'after-you': 3, outside: 4, 'after-stop': 5, stopped: 6 };
  rows.sort((x, y) => (x.a ?? Infinity) - (y.a ?? Infinity) || ORDER[x.kind] - ORDER[y.kind] || num(x.t.id, y.t.id));
  const last = Math.max(now + 3600e3, ...rows.map(r => r.b ?? r.a ?? 0));
  return { rows, from: now, to: last, done: kids.length - open.length, total: kids.length, finish: rows.some(r => r.a == null) ? null : Math.max(now, ...rows.map(r => r.b ?? r.a ?? now)) };
}

