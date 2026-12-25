// The pure part of the graph: where every card goes. No DOM, no clock, no storage: give it the data and a map of
// card sizes (id -> { w, h }) and it answers with positions, so it is tested with fake sizes.
// Layout is fixed (no physics): the same data and sizes always give the same places, so a refresh never moves a node.
import { PAD as FRAME_PAD } from '../model/frames.js';

// Card widths by kind, and the gaps the flow uses. `NEST_W` is a ticket inside an outcome frame.
export const NEST_W = 172;
export const CARD = { outcome: 420, ticket: 212, external: 212, start: 132, portal: 132 };
export const GAP_X = 72, GAP_Y = 18, COL_ROWS = 9, WS_ROWS = 30, HEAD = 34;

// Place nodes. One outcome: a column per stage, split when long. All outcomes: the ones linked by a wait first,
// left to right by depth, then the rest in a grid, needs-you first.
export function layout(data, size, width) {
  const pos = new Map(), heads = [];
  const nodes = data.nodes, cols = data.columns ?? [];
  if (data.frames) return nest(data, size, width);
  if (cols.length) return flow(data, size);
  if (data.links.length) return flow(data, size, CARD.outcome); // outcomes that wait on each other: the same flow as tickets
  const linked = new Set(data.links.flatMap(l => [l.source, l.target]));
  const depth = {};
  for (let pass = 0; pass < 6; pass++) for (const l of data.links) depth[l.target] = Math.max(depth[l.target] ?? 0, (depth[l.source] ?? 0) + 1);
  let y0 = 0;
  if (linked.size) {
    const byD = {};
    for (const n of nodes) if (linked.has(n.id)) (byD[depth[n.id] ?? 0] ??= []).push(n);
    for (const [d, list] of Object.entries(byD)) {
      let y = 0;
      for (const n of list) { pos.set(n.id, { x: d * (CARD.outcome + GAP_X), y }); y += size.get(n.id).h + GAP_Y; }
      y0 = Math.max(y0, y + 28);
    }
  }
  const rest = nodes.filter(n => !linked.has(n.id));
  const per = Math.max(3, Math.min(8, Math.floor((width / 0.75 - 120) / (CARD.outcome + 28)))); // laid out for the 70-75% first view
  for (let r = 0; r * per < rest.length; r++) {
    const row = rest.slice(r * per, r * per + per);
    row.forEach((n, i) => pos.set(n.id, { x: i * (CARD.outcome + 28), y: y0 }));
    y0 += Math.max(...row.map(n => size.get(n.id).h)) + 28;
  }
  return { pos, heads };
}

// A node graph in columns. Each group of nodes that wait on each other is laid out on its own: a node
// sits right of what it waits on, and vertically between the nodes it connects to, so wires run short and
// the shape follows the work, not a grid. Groups stack top to bottom, biggest first. Nodes that wait on
// nothing and feed nothing float in a loose staggered band below (done ones last).
export const STAGE_ORDER = { live: 0, running: 1, waiting: 2, held: 3, stopped: 4, ready: 5, new: 5, done: 6 };
export function flow(data, size, W = CARD.ticket) {
  const pos = new Map(), heads = [], quiet = new Set(), nodes = data.nodes, GX = Math.round(W * 0.42), GY = 26;
  const ins = new Map(nodes.map(n => [n.id, []])), outs = new Map(nodes.map(n => [n.id, []]));
  for (const l of data.links) if (ins.has(l.target) && outs.has(l.source)) { ins.get(l.target).push(l.source); outs.get(l.source).push(l.target); }
  const nb = id => [...ins.get(id), ...outs.get(id)], byNode = new Map(nodes.map(n => [n.id, n]));
  // One workstream's graph: a column stacks its outcomes in their slot order (the root and portals above them), so the
  // order you set by dragging a card is the order you see. Elsewhere a column follows its wires.
  const slot = id => { const n = byNode.get(id); return n?.kind !== 'outcome' ? -1 : Number.isFinite(n.order) ? n.order : 1e9; };
  const bySlot = data.ws ? (a, b) => slot(a) - slot(b) : () => 0;
  // Groups: nodes joined by any wire.
  const comp = new Map(), groups = [];
  for (const n of nodes) {
    if (comp.has(n.id) || !nb(n.id).length) continue;
    const g = [], st = [n.id]; comp.set(n.id, groups.length);
    while (st.length) { const id = st.pop(); g.push(id); for (const m of nb(id)) if (!comp.has(m)) { comp.set(m, groups.length); st.push(m); } }
    groups.push(g);
  }
  groups.sort((a, b) => b.length - a.length);
  // One workstream's graph is one group (another workstream's portal and what it feeds included), so a column is one stack in slot order.
  if (data.ws && groups.length > 1) groups.splice(0, groups.length, groups.flat());
  const h = id => size.get(id).h;
  let top = 0, right = 0;
  // A workstream's root with no wire (one that does not run) still takes the top left, and the graph starts below it,
  // so it never lands on the corner another workstream's label holds.
  const lone = data.ws ? nodes.find(n => n.kind === 'start' && !comp.has(n.id)) : null;
  if (lone) { pos.set(lone.id, { x: 0, y: 0 }); top = h(lone.id) + 40; }
  for (const g of groups) {
    // Rank: one step right of the furthest thing it waits on; then pull a source next to what it feeds.
    const rank = new Map(g.map(id => [id, 0]));
    for (let pass = 0; pass < g.length; pass++) {
      let moved = false;
      for (const id of g) for (const s0 of ins.get(id)) if (rank.get(id) < rank.get(s0) + 1) { rank.set(id, rank.get(s0) + 1); moved = true; }
      if (!moved) break;
    }
    for (const id of [...g].sort((a, b) => rank.get(b) - rank.get(a))) {
      const nx = outs.get(id).map(t => rank.get(t));
      if (!ins.get(id).length && nx.length) rank.set(id, Math.min(...nx) - 1);
    }
    const steps = [];
    for (const id of g) (steps[rank.get(id)] ??= []).push(id);
    // A workstream's column stays one stack in slot order; past WS_ROWS it staggers into two (below).
    // Elsewhere a step with more than COL_ROWS nodes wraps into several columns: the ones that feed the next step sit last,
    // nearest to it; the rest go first in stage order (needs you, running, open, done).
    const cols = steps.filter(Boolean).flatMap(c => {
      if (data.ws || c.length <= COL_ROWS) return [c];
      const s = [...c].sort((a, b) => (outs.get(a).length > 0) - (outs.get(b).length > 0) || (STAGE_ORDER[byNode.get(a)?.stage] ?? 5) - (STAGE_ORDER[byNode.get(b)?.stage] ?? 5));
      const k = Math.ceil(s.length / COL_ROWS), per = Math.ceil(s.length / k);
      return Array.from({ length: k }, (_, i) => s.slice(i * per, i * per + per));
    });
    // Vertical place: each node at the middle of its neighbours, a few sweeps each way, then pushed apart.
    const y = new Map();
    // A long workstream column staggers in slot order, left then right, each card half a card below the one before, so
    // its right cards get no start wire (`quiet`), which could only go around the left ones.
    const wide = c => data.ws && c.length > WS_ROWS;
    cols.forEach(c => { c.sort(bySlot); let t = 0; c.forEach(id => { y.set(id, t); t += h(id) + GY; }); });
    const mid = id => y.get(id) + h(id) / 2;
    const settle = (c, from) => {
      const want = new Map(c.map(id => { const v = from(id).filter(m => y.has(m)); return [id, v.length ? v.reduce((a, m) => a + mid(m), 0) / v.length - h(id) / 2 : y.get(id)]; }));
      c.sort((a, b) => bySlot(a, b) || want.get(a) - want.get(b));
      let last = -Infinity;
      const two = wide(c), end = [-Infinity, -Infinity];
      c.forEach((id, i) => {
        const v = two && i ? Math.max(end[i % 2], y.get(c[i - 1]) + h(c[i - 1]) / 2 + GY / 2)
          : data.ws && last > -Infinity ? last : Math.max(want.get(id), last); // a slot-ordered column packs tight
        y.set(id, v); last = end[i % 2] = v + h(id) + GY;
      });
      // Centre the stack on where it wanted to be, so it does not drift down.
      const shift = (c.reduce((a, id) => a + want.get(id), 0) - c.reduce((a, id) => a + y.get(id), 0)) / c.length;
      if (shift < 0 || data.ws) for (const id of c) y.set(id, y.get(id) + shift);
    };
    for (let sweep = 0; sweep < 8; sweep++) {
      if (sweep % 2 === 0) cols.forEach((c, i) => i && settle(c, id => ins.get(id)));
      else [...cols].reverse().forEach((c, i) => i && settle(c, id => outs.get(id)));
    }
    const minY = Math.min(...g.map(id => y.get(id))), maxY = Math.max(...g.map(id => y.get(id) + h(id)));
    // Horizontal: each step is a column, every card on its column's line.
    let left = 0;
    for (const c of cols) {
      c.forEach((id, i) => {
        const x = left + (wide(c) && i % 2 ? W + GX : 0);
        pos.set(id, { x, y: top + y.get(id) - minY });
        right = Math.max(right, x + W);
        if (wide(c) && i % 2) quiet.add(id);
      });
      left += (wide(c) ? 2 : 1) * (W + GX);
    }
    top += maxY - minY + 90;
  }
  // Loose nodes: a staggered band, open work first, done work after it.
  // Parked work is placed beside the root afterwards, so it holds no slot in the band.
  const loose = nodes.filter(n => !comp.has(n.id) && !n.parked && n !== lone).sort((a, b) => (STAGE_ORDER[a.stage] ?? 5) - (STAGE_ORDER[b.stage] ?? 5));
  if (loose.length) {
    const per = Math.max(3, Math.min(8, Math.floor(Math.max(right, 4 * (W + 30)) / (W + 30))));
    let x = 0, row = 0, rowH = 0;
    loose.forEach((n, i) => {
      if (i && i % per === 0) { row++; top += rowH + 30; rowH = 0; }
      x = (i % per) * (W + 30) + (row % 2 ? (W + 30) / 2 : 0);
      pos.set(n.id, { x, y: top + ((i % per) % 2 ? 14 : 0) });
      rowH = Math.max(rowH, h(n.id) + 14);
    });
  }
  return { pos, heads, quiet };
}

// Outcomes with their tickets inside. In each frame, tickets that wait on each other sit in steps left to
// right; the rest pack into a grid beside them. Frames pack into rows about one 70% screen wide, so the map
// scrolls down, not sideways.
export function nest(data, size, width) {
  const pos = new Map(), heads = [], frames = [], PAD = 14, TOP = 46, G = 10, GX = 34;
  const by = new Map(data.frames.map(f => [f.id, []]));
  for (const n of data.nodes) by.get(n.frame)?.push(n);
  const inner = new Map();
  for (const f of data.frames) {
    const list = by.get(f.id), ids = new Set(list.map(n => n.id));
    const own = data.links.filter(l => ids.has(l.source) && ids.has(l.target));
    const linked = new Set(own.flatMap(l => [l.source, l.target])), rank = new Map([...linked].map(id => [id, 0]));
    for (let pass = 0; pass < linked.size; pass++) {
      let moved = false;
      for (const l of own) if (rank.get(l.target) < rank.get(l.source) + 1 && rank.get(l.source) + 1 < linked.size) { rank.set(l.target, rank.get(l.source) + 1); moved = true; }
      if (!moved) break;
    }
    const at = new Map();
    let x = PAD, h = 0;
    const steps = [];
    for (const n of list) if (linked.has(n.id)) (steps[rank.get(n.id)] ??= []).push(n);
    for (const c of steps.filter(Boolean)) {
      c.sort((a, b) => (STAGE_ORDER[a.stage] ?? 5) - (STAGE_ORDER[b.stage] ?? 5));
      let y = TOP;
      for (const n of c) { at.set(n.id, { x, y }); y += size.get(n.id).h + G; }
      h = Math.max(h, y); x += NEST_W + GX;
    }
    const rest = list.filter(n => !linked.has(n.id)).sort((a, b) => (STAGE_ORDER[a.stage] ?? 5) - (STAGE_ORDER[b.stage] ?? 5));
    if (rest.length) {
      const per = Math.max(1, Math.min(5, Math.ceil(Math.sqrt(rest.length / 1.6)))), tops = new Array(per).fill(TOP);
      rest.forEach((n, i) => { const c = i % per; at.set(n.id, { x: x + c * (NEST_W + G), y: tops[c] }); tops[c] += size.get(n.id).h + G; });
      h = Math.max(h, ...tops); x += per * (NEST_W + G) - G + GX;
    }
    inner.set(f.id, { at, w: Math.max(x - GX + PAD, 340), h: Math.max(h, TOP + 30) - G + PAD });
  }
  // Outcomes that wait on each other come first, as a flow: an outcome sits right of the one it waits on.
  const fr = new Map(data.nodes.map(n => [n.id, n.frame])), fl = new Set();
  for (const l of data.links) { const a = fr.get(l.source), b = fr.get(l.target); if (a && b && a !== b) fl.add(`${a}>${b}`); }
  const fpairs = [...fl].map(k => k.split('>')), frank = new Map(fpairs.flat().map(id => [id, 0]));
  for (let pass = 0; pass < frank.size; pass++) {
    let moved = false;
    for (const [a, b] of fpairs) if (frank.get(b) < frank.get(a) + 1 && frank.get(a) + 1 < frank.size) { frank.set(b, frank.get(a) + 1); moved = true; }
    if (!moved) break;
  }
  let fx = 0, fy = 0, rh = 0;
  const cols = [];
  for (const f of data.frames) if (frank.has(f.id)) (cols[frank.get(f.id)] ??= []).push(f);
  for (const c of cols.filter(Boolean)) {
    let y = 34, cw = 0;
    for (const f of c) {
      const { at, w, h } = inner.get(f.id);
      frames.push({ ...f, x: fx, y, w, h });
      for (const [id, p] of at) pos.set(id, { x: fx + p.x, y: y + p.y });
      y += h + 40; cw = Math.max(cw, w);
    }
    fx += cw + 90; fy = Math.max(fy, y);
  }
  if (frank.size) { heads.push({ x: 0, w: fx - 90, text: 'Outcomes that wait on each other' }); fx = 0; fy += 30; }
  // The rest pack into rows about one 70% screen wide.
  const row = Math.max(1400, width / 0.7 - 120);
  for (const f of data.frames) {
    if (frank.has(f.id)) continue;
    const { at, w, h } = inner.get(f.id);
    if (fx && fx + w > row) { fx = 0; fy += rh + 40; rh = 0; }
    frames.push({ ...f, x: fx, y: fy, w, h });
    for (const [id, p] of at) pos.set(id, { x: fx + p.x, y: fy + p.y });
    fx += w + 40; rh = Math.max(rh, h);
  }
  return { pos, heads, frames };
}

export function laneFlow(ids, allLinks, byId, size) {
  const own = new Set(ids), links = allLinks.filter(l => own.has(l.source) && own.has(l.target));
  const nb = new Map(ids.map(id => [id, []]));
  for (const l of links) { nb.get(l.source).push(l.target); nb.get(l.target).push(l.source); }
  const seen = new Set(), groups = [], loose = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    if (!nb.get(id).length) { loose.push(id); seen.add(id); continue; }
    const g = [], st = [id]; seen.add(id);
    while (st.length) { const x = st.pop(); g.push(x); for (const m of nb.get(x)) if (!seen.has(m)) { seen.add(m); st.push(m); } }
    groups.push(g);
  }
  // The lane's top-ranked outcome (ids come in the owner's order) takes column one: its group leads, or it stands alone there.
  groups.sort((a, b) => b.includes(ids[0]) - a.includes(ids[0]) || b.length - a.length);
  const alone = loose.length && loose[0] === ids[0] ? loose.shift() : null;
  // Every card sits in a shared column: the same pitch in every lane, so columns line up down the page.
  const out = new Map(), G = 26, W = CARD.outcome, P = W + Math.round(W * 0.42);
  let col = 0, tall = 0;
  if (alone) { out.set(alone, { x: 0, y: 0 }); col = 1; tall = size.get(alone).h; }
  for (const g of groups) {
    const set = new Set(g), at = flow({ nodes: g.map(id => byId.get(id)), links: links.filter(l => set.has(l.source)) }, size, W).pos;
    const pts = [...at], x0 = Math.min(...pts.map(([, p]) => p.x)), y0 = Math.min(...pts.map(([, p]) => p.y));
    let last = 0;
    for (const [id, p] of pts) { const c = Math.round((p.x - x0) / P); out.set(id, { x: (col + c) * P, y: p.y - y0 }); last = Math.max(last, c); tall = Math.max(tall, p.y - y0 + size.get(id).h); }
    col += last + 1;
  }
  if (loose.length) {
    const hMax = Math.max(...loose.map(id => size.get(id).h));
    const per = Math.max(2, Math.floor((Math.max(tall, 2 * hMax) + G) / (hMax + G)));
    loose.forEach((id, i) => out.set(id, { x: (col + Math.floor(i / per)) * P, y: (i % per) * (hMax + G) }));
  }
  return out;
}


// ---- Move cards and Link (the graph card study) ---------------------------------------------------------------------
// Arrange: drag cards where they make sense to you, snapped to 8px, also above the top row or left of the first column.
export const snap8 = v => Math.round(v / 8) * 8 || 0;
// Only a ticket or an outcome card takes a link, and not onto itself.
export const canLink = (a, b) => !!a && !!b && a.id !== b.id && !['start', 'external', 'site', 'portal'].includes(a.kind) && !['start', 'external', 'site', 'portal'].includes(b.kind) && !String(a.key).startsWith('__') && !String(b.key).startsWith('__');
// A curve between an out port and an in port, as the wires draw it.
// A line from an out port (a card's right edge) to an in port (a card's left edge). Forward, a flat curve. Back to a card on
// its left, a flat curve would run through the cards between and hide there, where no click reaches it: it goes around
// them instead, out to the right, along the nearest clear lane above or below every card it passes (`cards`: {x, y, w, h}),
// and in from the left.
const LANE_GAP = 20, TURN = 28;
const laneAt = (cards, x0, x1, y, dir) => {
  const across = cards.filter(c => c.x < x1 && c.x + c.w > x0);
  for (let moved = true, n = 0; moved && n <= across.length; n++) {
    moved = false;
    for (const c of across) if (y > c.y - LANE_GAP && y < c.y + c.h + LANE_GAP) { y = dir < 0 ? c.y - LANE_GAP : c.y + c.h + LANE_GAP; moved = true; }
  }
  return y;
};
// Forward, a curve that would pass behind a card it does not join
// turns in the gap after its card onto the nearest clear lane above or below the cards between, and turns back in the gap before
// the card it enters.
const behind = (d, cards, x1, x2) => {
  const p = d.match(/-?[\d.]+/g).map(Number), across = cards.filter(c => c.x < x2 && c.x + c.w > x1);
  for (let k = 1; k < 32 && across.length; k++) {
    const t = k / 32, u = 1 - t, x = u ** 3 * p[0] + 3 * u * u * t * p[2] + 3 * u * t * t * p[4] + t ** 3 * p[6], y = u ** 3 * p[1] + 3 * u * u * t * p[3] + 3 * u * t * t * p[5] + t ** 3 * p[7];
    if (across.some(c => x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h)) return true;
  }
  return false;
};
export const curveD = ([x1, y1], [x2, y2], cards = []) => {
  if (x2 >= x1 || !cards.length) {
    const c = Math.max(50, Math.abs(x2 - x1) / 2), d = `M${x1} ${y1}C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`;
    if (x2 - x1 < 4 * TURN || !behind(d, cards, x1, x2)) return d;
    const a = x1 + 2 * TURN, b = x2 - 2 * TURN, mid = (y1 + y2) / 2;
    const up = laneAt(cards, x1, x2, Math.min(y1, y2), -1), down = laneAt(cards, x1, x2, Math.max(y1, y2), 1);
    const y = mid - up <= down - mid ? up : down;
    return `M${x1} ${y1}C${x1 + TURN} ${y1} ${x1 + TURN} ${y} ${a} ${y}L${b} ${y}C${x2 - TURN} ${y} ${x2 - TURN} ${y2} ${x2} ${y2}`;
  }
  const a = x1 + TURN, b = x2 - TURN, mid = (y1 + y2) / 2;
  const up = laneAt(cards, b, a, Math.min(y1, y2), -1), down = laneAt(cards, b, a, Math.max(y1, y2), 1);
  const y = mid - up <= down - mid ? up : down;
  return `M${x1} ${y1}C${a} ${y1} ${a} ${y} ${x1} ${y}L${x2} ${y}C${b} ${y} ${b} ${y2} ${x2} ${y2}`;
};

// Another work stream's stub (a portal) sits in the gap left of the first card it feeds (the leftmost, then the highest), at that
// card's height, so its line is short and crosses no other card. A stub with a saved spot keeps it. Answers id -> { x, y }.
export function stubSpots(data, pos, size, saved = {}) {
  const out = new Map(), gap = Math.round(CARD.outcome * 0.42);
  for (const n of data.nodes) {
    if (n.kind !== 'portal' || n.out || n.both || saved[n.id] || !pos.has(n.id)) continue;
    const fed = data.links.filter(l => l.source === n.id && pos.has(l.target)).map(l => pos.get(l.target)).sort((a, b) => a.x - b.x || a.y - b.y);
    if (fed.length) out.set(n.id, { x: fed[0].x - gap - (size.get(n.id)?.w ?? CARD.portal), y: fed[0].y });
  }
  return out;
}
// The stub of a work stream that waits on this one (`out`) mirrors it: right of the last card that holds it up, at that card's height.
// The flow never sees it, so it moves no card: when a card or another stub is there, it takes the nearest clear height in its column.
export function outStubSpots(data, pos, size, saved = {}) {
  const out = new Map(), gap = Math.round(CARD.outcome * 0.42);
  const stubs = data.nodes.filter(n => n.kind === 'portal' && n.out), ids = new Set(stubs.map(n => n.id));
  const taken = [...pos].filter(([id]) => size.has(id) && (!ids.has(id) || saved[id])).map(([id, p]) => [p, size.get(id)]);
  for (const n of stubs) {
    if (saved[n.id] && pos.has(n.id)) continue;
    const s = size.get(n.id) ?? { w: CARD.portal, h: 34 }, right = l => pos.get(l.source).x + (size.get(l.source)?.w ?? CARD.outcome);
    const by = data.links.filter(l => l.target === n.id && pos.has(l.source)).sort((a, b) => right(b) - right(a) || pos.get(a.source).y - pos.get(b.source).y)[0];
    if (!by) continue;
    const x = right(by) + gap, y0 = pos.get(by.source).y, col = taken.filter(([q, t]) => q.x < x + s.w && x < q.x + t.w);
    const y = [y0, ...col.flatMap(([q, t]) => [q.y - s.h - CARD_GAP, q.y + t.h + CARD_GAP])].filter(v => !col.some(([q, t]) => meets({ x, y: v }, s, q, t))).sort((a, b) => Math.abs(a - y0) - Math.abs(b - y0) || b - a)[0] ?? y0;
    out.set(n.id, { x, y }); taken.push([{ x, y }, s]);
  }
  return out;
}

// Positions stay where they were put. A redraw (a stream event, a refresh, a card that grew a line) lays the flow out
// again, but a card that is already on the page keeps its place; only a node that is new is placed, in the free
// space the flow chose for it, moved down past any card it would cover. A change of structure (more than half the nodes
// new, or other column heads) lays everything out afresh. Nothing here reads the pointer: a hover moves no card.
export function stablePositions(mem, pos, size, heads = []) {
  const headKey = JSON.stringify(heads.map(h => h.text));
  const ids = [...pos.keys()];
  const fresh = ids.filter(id => !mem?.pos.has(id));
  if (!mem || mem.headKey !== headKey || fresh.length > Math.max(3, ids.length / 2)) return { pos, mem: { pos: new Map(pos), headKey, size: new Map(size) } };
  const out = new Map();
  for (const id of ids) if (!fresh.includes(id)) out.set(id, mem.pos.get(id));
  // A card that grew or shrank (a line, a badge) moves the cards below it in its own column by the difference, in order; no other column moves.
  if (mem.size) {
    const cols = new Map();
    for (const [id, p] of out) { const k = Math.round(p.x); (cols.get(k) ?? cols.set(k, []).get(k)).push(id); }
    for (const col of cols.values()) {
      col.sort((a, b) => out.get(a).y - out.get(b).y);
      let shift = 0;
      for (const id of col) {
        const q = out.get(id); if (shift) out.set(id, { x: q.x, y: q.y + shift });
        const was = mem.size.get(id)?.h, now = size.get(id)?.h;
        if (was != null && now != null && Math.abs(now - was) >= 1) shift += now - was;
      }
    }
  }
  const hit = (p, s, o, os) => p.x < o.x + os.w && o.x < p.x + s.w && p.y < o.y + os.h && o.y < p.y + s.h;
  for (const id of fresh) {
    let p = { ...pos.get(id) }; const s = size.get(id) ?? { w: 0, h: 0 };
    for (let guard = 0; guard < 50; guard++) { const o = [...out].find(([k, q]) => hit(p, s, q, size.get(k) ?? { w: 0, h: 0 })); if (!o) break; p = { x: p.x, y: o[1].y + (size.get(o[0])?.h ?? 0) + GAP_Y }; }
    out.set(id, p);
  }
  return { pos: out, mem: { pos: new Map(out), headKey, size: new Map(size) } };
}

// No two cards ever overlap.
// The gap keeps the badge that sits on a card's top edge clear of the card above it.
export const CARD_GAP = 24;
// The row under a work stream card that shows on hover (graph.css .gnote.add and .tsz): Add a note, or the note's text sizes.
export const NOTE_SLOT = 24;
const meets = (p, s, q, t) => p.x < q.x + t.w && q.x < p.x + s.w && p.y < q.y + t.h + CARD_GAP && q.y < p.y + s.h + CARD_GAP;
const NONE = { w: 0, h: 0 };
// Where the card `id` can go, nearest to `want`, with every other card staying where it is.
export function freeSpot(id, want, pos, size) {
  const s = size.get(id) ?? NONE, others = [...pos].filter(([k]) => k !== id).map(([k, q]) => [q, size.get(k) ?? NONE]);
  const free = p => !others.some(([q, t]) => meets(p, s, q, t));
  if (free(want)) return want;
  const xs = [want.x, ...others.flatMap(([q, t]) => [q.x - s.w, q.x + t.w])], ys = [want.y, ...others.flatMap(([q, t]) => [q.y - s.h - CARD_GAP, q.y + t.h + CARD_GAP])];
  let best = null, far = Infinity;
  for (const x of xs) for (const y of ys) { const d = (x - want.x) ** 2 + (y - want.y) ** 2; if (d < far && free({ x, y })) { best = { x, y }; far = d; } }
  return best ?? want;
}
// Every card, top first: one that meets a card already placed moves down below it.
// zone (optional): id -> { key, l, t, r, b }, the held zone a card sits in and the room that zone takes around it. Against a
// card outside that zone the card counts that room as its own, so the striped zone never runs into another card.
export function separate(pos, size, zone = null) {
  const out = new Map();
  const box = (id, p, other) => {
    const s = size.get(id) ?? NONE, z = zone?.get(id);
    if (!z || zone.get(other)?.key === z.key) return [p, s];
    return [{ x: p.x - z.l, y: p.y - z.t }, { w: s.w + z.l + z.r, h: s.h + z.t + z.b }];
  };
  for (const [id, was] of [...pos].sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x)) {
    let p = was;
    for (let hit; (hit = [...out].find(([k, q]) => { const [a, as] = box(id, p, k), [b, bs] = box(k, q, id); return meets(a, as, b, bs); }));) {
      const [a] = box(id, p, hit[0]), [b, bs] = box(hit[0], hit[1], id);
      p = { x: p.x, y: b.y + bs.h + CARD_GAP + (p.y - a.y) };
    }
    out.set(id, p);
  }
  return out;
}

// Where the saved layout puts each card. saved: { id: [x, y] }, the stored spots; frames: [{ x, y, w, h, members }].
// A stored card goes back to its spot when that spot is still clear: in its frame when a frame holds it, on no frame when none
// does, and on no other stored loose card. A card in a frame keeps its spot when its top sits in the frame, however tall it is now
// (an opened card): makeRoom grows the frame around it and moves its frame-mates and the rows below down. Every other card (a new one,
// or one whose spot is no longer clear) takes its automatic spot, moved down below any frame it falls on. Answers the spots that
// differ from pos.
const inFrame = (p, s, f) => p.x >= f.x && p.y >= f.y && p.x + s.w <= f.x + f.w && p.y < f.y + f.h;
const onFrame = (p, s, f) => p.x < f.x + f.w && f.x < p.x + s.w && p.y < f.y + f.h && f.y < p.y + s.h;
export function placeSaved(pos, size, { saved = {}, frames = [] } = {}) {
  const out = new Map(), taken = [];
  for (const [id, xy] of Object.entries(saved)) {
    if (!pos.has(id) || !Array.isArray(xy)) continue;
    const p = { x: xy[0], y: xy[1] }, s = size.get(id) ?? NONE, home = frames.find(f => f.members.includes(id));
    const clear = home ? inFrame(p, s, home) : !frames.some(f => onFrame(p, s, f)) && !taken.some(([q, t]) => meets(p, s, q, t));
    if (clear) { out.set(id, p); if (!home) taken.push([p, s]); }
  }
  if (frames.length) for (const [id, was] of pos) {
    if (out.has(id)) continue;
    let p = was;
    const s = size.get(id) ?? NONE;
    for (let f, n = 0; n <= frames.length && (f = frames.find(g => onFrame(p, s, g))); n++) p = { x: p.x, y: f.y + f.h + CARD_GAP };
    if (p !== was) out.set(id, p);
  }
  return out;
}

// The frames as drawn at 100%. A frame fitted round its cards (fit, model/stream-layout.js)
// takes no more than their height as it is now, so it gives back the room a card took while it was open, with the same room under its cards as
// above them; a frame sized larger by hand keeps its size. spots: { id: [x, y] }, the cards' stored spots; size: id -> { w, h }.
export function fitFrames(frames, spots, size) {
  return frames.map(f => {
    const b = f.members.filter(m => Array.isArray(spots[m]) && size.has(m)).map(m => spots[m][1] + size.get(m).h);
    return f.fit && b.length ? { ...f, h: Math.min(f.h, Math.max(...b) + FRAME_PAD - f.y) } : f; // it grows in makeRoom
  });
}

// Room at the zoom in use. Zoomed out, a note and a frame's name keep their floor size on screen (graph.css --ts-f), so they take more
// of the canvas than at 100%: a frame grows to hold its cards, and the rows under a note or a name move down by what it adds (the
// owner's busy-graph design). Nothing stored moves; a layout with room to spare is left as it is.
// pos: id -> { x, y } where the cards sit; size: id -> { w, h } measured at this zoom; frames: [{ id, x, y, w, h, members }];
// head: frame id -> the height its name takes above it. Answers the cards that move (id -> { x, y }) and the frames as drawn.
// keep: id -> { l, t, r, b }, room a loose card takes beyond its box that a frame and its name stay out of (look B: the name
// stands in clear space): the held zone drawn round it, and the row under it where Add a note and the text sizes show (NOTE_SLOT).
export function makeRoom(pos, size, frames, head = {}, keep = {}) {
  const out = new Map(), at = id => out.get(id) ?? pos.get(id), z = id => size.get(id) ?? NONE;
  const gap = (a, b) => (a.f || b.f ? 0 : CARD_GAP); // a frame keeps its own room inside it (its PAD) and above it (its name)
  const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h + gap(a, b) && b.y < a.y + a.h + gap(a, b);
  const box = id => ({ ...at(id), ...z(id) });
  const drawn = frames.map(f => ({ ...f, members: f.members.filter(m => pos.has(m)) }));
  for (const f of drawn) { // inside a frame its cards keep their order and push apart; the frame grows to hold them
    const placed = [];
    for (const m of [...f.members].sort((a, b) => at(a).y - at(b).y || at(a).x - at(b).x)) {
      for (let hit; (hit = placed.find(q => hits(box(m), box(q))));) out.set(m, { x: at(m).x, y: at(hit).y + z(hit).h + CARD_GAP });
      placed.push(m);
    }
    if (f.members.length) f.h = Math.max(f.h, Math.max(...f.members.map(m => at(m).y + z(m).h)) + FRAME_PAD - f.y);
  }
  const held = new Set(drawn.flatMap(f => f.members));
  const blocks = [...drawn.map((f, i) => ({ f, x: f.x, y: f.y - (head[f.id] ?? 0), w: f.w, h: f.h + (head[f.id] ?? 0), end: frames[i].y + frames[i].h })), ...[...pos.keys()].filter(id => !held.has(id) && size.has(id)).map(id => ({ id, ...box(id) }))]
    .sort((a, b) => a.y - b.y || a.x - b.x);
  for (const b of blocks) { b.top = b.y; b.end ??= b.y + b.h; } // where it was, so a block that must move keeps the space it had
  // A loose card as a frame meets it: with the room it keeps (keep), so no frame's name lies in a held zone or on a note slot.
  const grow = (c, o) => { const k = o.f && !c.f && keep[c.id]; return k ? { ...c, x: c.x - k.l, y: c.y - k.t, w: c.w + k.l + k.r, h: c.h + k.t + k.b, top: c.top - k.t, end: c.end + k.b } : c; };
  const placed = [];
  for (const b of blocks) { // top to bottom: a frame (its name, its cards) or a loose card that meets one above it moves down below it
    for (let hit; (hit = placed.find(q => hits(grow(b, q), grow(q, b))));) {
      const B = grow(b, hit), H = grow(hit, b);
      const dy = H.y + H.h + Math.max(gap(b, hit), B.top - H.end) - B.y;
      b.y += dy;
      if (b.f) { b.f.y += dy; for (const m of b.f.members) out.set(m, { x: at(m).x, y: at(m).y + dy }); } else out.set(b.id, { x: at(b.id).x, y: b.y });
    }
    placed.push(b);
  }
  return { pos: out, frames: drawn };
}
