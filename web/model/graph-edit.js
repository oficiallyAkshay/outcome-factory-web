// Editing an outcome graph by hand: draw a wait, take one off, set who gets slots first in a column. Pure: each
// function answers with the engine requests to send and the requests that undo them; ctl/graph.js sends them.

// The chain of waits from `from` to `to` along the graph's links (source first), as node ids, or null when there is none.
export function chainOf(links, from, to) {
  const next = new Map();
  for (const l of links) (next.get(l.source) ?? next.set(l.source, []).get(l.source)).push(l.target);
  const prev = new Map([[from, null]]), queue = [from];
  while (queue.length) {
    const x = queue.shift();
    if (x === to) { const out = []; for (let y = x; y != null; y = prev.get(y)) out.unshift(y); return out; }
    for (const y of next.get(x) ?? []) if (!prev.has(y)) { prev.set(y, x); queue.push(y); }
  }
  return null;
}

// Why `blocked` may not wait on `blocker`: the blocker already waits on it, so the new wait closes a loop. Null when it does not.
export function loopReason(links, blocker, blocked) {
  const chain = chainOf(links, blocked.id, blocker.id);
  if (!chain) return null;
  const via = chain.slice(1, -1).map(id => String(id).replace(/^o:/, ''));
  return `${blocker.key} already waits on ${blocked.key}${via.length ? ` through ${via.join(', ')}` : ''}, so this would make a loop`;
}

const blockersPath = id => `tickets/${encodeURIComponent(id)}/blockers`;

// Draw a line: `blocked` waits on `blocker`. Undo takes the wait off again.
export function linkEdit(blocker, blocked) {
  return {
    text: `${blocked.key} waits on ${blocker.key}`,
    run: [{ path: blockersPath(blocked.key), body: { add: [blocker.key] } }],
    undo: [{ path: blockersPath(blocked.key), body: { remove: [blocker.key] } }],
  };
}

// The outcome links one line between two outcome cards stands for: every outcome folded into the `to` card (its own, or one
// whose head has it as top ancestor) that waits on an outcome of the `from` card. A ticket link that crosses the two cards draws no
// line (graphData), so removing the line leaves it. Folding is graphData's.
export function waitsUnder(outs, from, to) {
  const oid = new Map(outs.map(o => [o.id, o]));
  const top = o => { const seen = new Set(); while (o.head?.parent && oid.has(o.head.parent) && !seen.has(o.id)) { seen.add(o.id); o = oid.get(o.head.parent); } return o.id; };
  const out = [];
  for (const o of outs) {
    if (top(o) !== to || !o.head) continue;
    const ids = (o.head.blockers ?? []).filter(b => oid.has(b) && top(oid.get(b)) === from);
    if (ids.length) out.push({ ticket: o.head.id, ids });
  }
  return out;
}

// Remove a line: take off every wait it stands for. Undo puts them back.
export function unlinkEdit(outs, from, to) {
  const waits = waitsUnder(outs, from.key, to.key), n = waits.reduce((a, w) => a + w.ids.length, 0);
  return {
    text: `${to.key} no longer waits on ${from.key}${n > 1 ? `: ${n} outcome links removed` : ''}`,
    run: waits.map(w => ({ path: blockersPath(w.ticket), body: { remove: w.ids } })),
    undo: waits.map(w => ({ path: blockersPath(w.ticket), body: { add: w.ids } })),
  };
}

// A card moved in its column. `lane` is the workstream's outcome keys in their slot order; `col` the column's keys in
// their new order, top first. The column's cards keep the places in the lane they held, filled in the new order, so
// no card outside the column moves.
export function reorderLane(lane, col) {
  const set = new Set(col), out = [...lane];
  let i = 0;
  lane.forEach((k, at) => { if (set.has(k)) out[at] = col[i++]; });
  return out;
}

// The lane order as the engine's places: each outcome's sort key is its index. Every key is sent, since a read shows
// positions and not the stored keys.
const places = lane => lane.map((key, order) => ({ path: `outcomes/${encodeURIComponent(key)}/place`, body: { order } }));
export function orderEdit(lane, col, moved) {
  const after = reorderLane(lane, col), at = after.indexOf(moved);
  return {
    text: `${moved} now gets slots ${at === 0 ? 'first' : `after ${after[at - 1]}`}`,
    run: places(after),
    undo: places(lane),
  };
}

// One order: a card's height in its column is the order it gets slots. `cards` are the outcome cards as drawn,
// [{ key, x, y }]; a card whose left edge is less than `half` (half a card) right of a column's first card is in that column. Each
// column, top to bottom, takes the places in the lane its cards held (reorderLane). The edit that makes the lane match, or null when
// it already does.
export function columnOrderEdit(lane, cards, half) {
  const inLane = new Set(lane), cols = [];
  for (const c of cards.filter(c => inLane.has(c.key)).sort((a, b) => a.x - b.x)) {
    const col = cols.at(-1);
    if (col && c.x - col[0].x < half) col.push(c); else cols.push([c]);
  }
  const after = cols.reduce((l, col) => reorderLane(l, [...col].sort((a, b) => a.y - b.y || a.x - b.x).map(c => c.key)), lane);
  const at = after.findIndex((k, i) => k !== lane[i]);
  if (at < 0) return null;
  return { text: `${after[at]} now gets slots ${at === 0 ? 'first' : `after ${after[at - 1]}`}`, run: places(after), undo: places(lane) };
}

// ---- The edit shows at once ------------------------------------------------------------------------------------------------
// What the requests of an edit change on the tickets, by id: a ticket's waits (`blockers`) or an outcome's slot order (`order`). The
// page puts these on its tickets before the engine answers, so the graph draws the edit on the next frame.
const EDIT_PATH = /^(?:tickets|outcomes)\/([^/]+)\/(blockers|place)$/;
export function editFields(tickets, run) {
  const by = new Map((tickets ?? []).map(t => [t.id, t])), out = {};
  for (const { path, body } of run) {
    const m = EDIT_PATH.exec(path); if (!m) continue;
    const id = decodeURIComponent(m[1]);
    if (m[2] === 'place') { out[id] = { ...out[id], order: body.order }; continue; }
    const was = out[id]?.blockers ?? by.get(id)?.blockers ?? [], off = new Set(body.remove ?? []);
    out[id] = { ...out[id], blockers: [...new Set([...was.filter(x => !off.has(x)), ...(body.add ?? [])])] };
  }
  return out;
}
// A read of the engine's tickets with the edits still held put back on: an edit on its way (no `until` yet) always stays; a saved one
// stays until a read shows it (the tracker agrees) or until its time is up. Answers the rows and the holds left. The clock is read
// only when a saved edit is held, so a read with nothing held costs no look at it.
const sameVal = (a, b) => (Array.isArray(b) ? [...(a ?? [])].sort().join('\n') === [...b].sort().join('\n') : (a ?? null) === b);
export function holdEdits(tickets, held = {}, clock = Date.now) {
  const left = {};
  const rows = (tickets ?? []).map(t => {
    const h = held[t.id]; if (!h) return t;
    if (h.until != null && (clock() > h.until || Object.entries(h.fields).every(([k, v]) => sameVal(t[k], v)))) return t;
    left[t.id] = h; return { ...t, ...h.fields };
  });
  return { tickets: rows, held: left };
}
