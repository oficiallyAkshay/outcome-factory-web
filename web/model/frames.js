// Frames on a work stream's graph (look B): a titled grey area that groups cards. Pure: each
// edit answers the frames and card spots it makes, or { err } with the reason it is refused. The engine keeps the same rules
// (src/layout.mjs): no two frames overlap, a card is in one frame at most, a frame is never smaller than its cards.
//   frames: [{ id, title, x, y, w, h, members: [cardId] }]   boxes: Map cardId -> { x, y, w, h }, every card on the graph now
// A frame may lie on no loose card (a card no frame holds): its cards are the cards it covers.

export const PAD = 16; // the room a frame keeps around its cards: under the gap between two cards of a column, so a frame around some of a column covers none of the rest
const meets = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const keyOf = id => String(id).replace(/^o:/, '');

// The smallest frame around these boxes, PAD clear on each side.
export function fitOf(boxes) {
  const x0 = Math.min(...boxes.map(b => b.x)), y0 = Math.min(...boxes.map(b => b.y));
  const x1 = Math.max(...boxes.map(b => b.x + b.w)), y1 = Math.max(...boxes.map(b => b.y + b.h));
  return { x: x0 - PAD, y: y0 - PAD, w: x1 - x0 + 2 * PAD, h: y1 - y0 + 2 * PAD };
}
export const union = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
export const frameOf = (frames, id) => frames.find(f => f.members.includes(id)) ?? null;
// The band above a frame where its name sits (graph.css .gfr-head: one line of the name and its gap). A card or frame above the frame
// that reaches into it would hide the name and its Remove frame, so no click could reach them.
const HEAD = 32;
// How far down the frame must go for its name band to be clear of every card it does not hold and every other frame that sits above
// it, and the first thing in the way ({ dy, by }; dy 0 when clear). Snapped to 8px, as card spots are.
export function nameRoom(f, frames, boxes) {
  const above = [...[...boxes].filter(([id]) => !f.members.includes(id)).map(([id, b]) => ({ ...b, by: keyOf(id) })), ...frames.filter(g => g.id !== f.id).map(g => ({ ...g, by: `frame ${g.title || g.id}` }))];
  let dy = 0, by = null;
  for (let hit; (hit = above.find(b => b.y < f.y + dy && meets({ x: f.x, y: f.y + dy - HEAD, w: f.w, h: HEAD }, b)));) { dy = Math.ceil((hit.y + hit.h + HEAD - f.y) / 8) * 8; by ??= hit.by; }
  return { dy, by };
}
// An edit that would put more of the frame's name under something than before is refused with what is in the way.
const nameFault = (f, was, frames, boxes) => { const n = nameRoom(f, frames, boxes); return n.dy > (was ? nameRoom(was, frames, boxes).dy : 0) ? `its name would lie under ${n.by}` : null; };

// Why frame `f`, placed among `frames` (its own old self left out) with the cards at `boxes`, is refused; null when it is not.
export function frameFault(f, frames, boxes) {
  const others = frames.filter(g => g.id !== f.id);
  if (others.some(g => meets(f, g))) return 'it would lie on another frame';
  for (const [id, b] of boxes) if (!f.members.includes(id) && !frameOf(others, id) && meets(f, b)) return `it would cover ${keyOf(id)}, a card in no frame`;
  return null;
}

// A new frame around the cards `ids`, fitted to them, at any time. When a card, node or frame above would cover its name or its top, the frame and its
// cards go down until the name is clear (spots: { cardId: [x, y] }); the cards below them make room (graph/layout.js placeSaved).
// others: the boxes of the graph's other nodes (the start node), which may cover a name too.
export function makeFrame(ids, { frames, boxes, others = new Map() }, id, title = '') {
  if (!ids.length) return { err: 'Select cards first: Cmd+drag a box around them' };
  const held = ids.find(k => frameOf(frames, k));
  if (held) return { err: `${keyOf(held)} is already in a frame` };
  const f0 = { id, title, ...fitOf(ids.map(k => boxes.get(k))), members: [...ids] };
  // A frame or loose card that ends above the selected cards, within the new frame's top room, is no fault: the frame goes down below it.
  const top = f0.y + PAD, below = b => b.y + b.h > top;
  const err = frameFault(f0, frames.filter(below), new Map([...boxes].filter(([k, b]) => ids.includes(k) || below(b))));
  if (err) return { err };
  const { dy } = nameRoom(f0, frames, new Map([...boxes, ...others]));
  if (!dy) return { frame: f0 };
  const f = { ...f0, y: f0.y + dy }, spots = Object.fromEntries(ids.map(k => [k, [boxes.get(k).x, boxes.get(k).y + dy]]));
  return frames.some(g => meets(f, g)) ? { err: 'it would lie on another frame' } : { frame: f, spots };
}

// The frame moved by (dx, dy), its cards with it. spots: { cardId: [x, y] } the cards' new spots.
export function moveFrame(fid, dx, dy, { frames, boxes }) {
  const f0 = frames.find(f => f.id === fid);
  if (!f0) return { err: 'that frame is gone' };
  const f = { ...f0, x: f0.x + dx, y: f0.y + dy }, moved = new Map(boxes), spots = {};
  for (const k of f.members) { const b = boxes.get(k); if (!b) continue; moved.set(k, { ...b, x: b.x + dx, y: b.y + dy }); spots[k] = [b.x + dx, b.y + dy]; }
  const err = frameFault(f, frames, moved) ?? nameFault(f, f0, frames, moved);
  return err ? { err } : { frame: f, spots };
}

// The frame takes the bounds `rect` dragged by its edges, never smaller than its cards: it keeps at least their fitted area.
export function resizeFrame(fid, rect, { frames, boxes }) {
  const f0 = frames.find(f => f.id === fid);
  if (!f0) return { err: 'that frame is gone' };
  const held = f0.members.map(k => boxes.get(k)).filter(Boolean);
  const f = { ...f0, ...(held.length ? union(rect, fitOf(held)) : rect) };
  const err = frameFault(f, frames, boxes) ?? nameFault(f, f0, frames, boxes);
  return err ? { err } : { frame: f };
}

// A card dropped at [x, y] in the Edit layout mode. Its middle inside a frame puts it in that frame, which grows to fit it; its
// middle outside every frame takes it out of its frame. A card is in one frame at most, so joining a frame leaves the old one.
// Answers the frames that change, in two lists: `before` lose a card (written before the card), `after` gain or grow (after it).
// into: the frame the card was dragged into (its middle was in it before the card was set clear of the cards there), else none.
export function dropCard(id, [x, y], { frames, boxes }, into0 = null) {
  const b = { ...(boxes.get(id) ?? { w: 0, h: 0 }), x, y }, mx = x + b.w / 2, my = y + b.h / 2;
  const moved = new Map(boxes).set(id, b), from = frameOf(frames, id);
  const into = frames.find(f => f.id === into0) ?? frames.find(f => mx >= f.x && mx <= f.x + f.w && my >= f.y && my <= f.y + f.h) ?? null;
  const before = from && from !== into ? [{ ...from, members: from.members.filter(k => k !== id) }] : [];
  const rest = frames.map(f => before.find(g => g.id === f.id) ?? f);
  if (!into) return rest.some(f => meets(f, b)) ? { err: 'it would lie under a frame it is not in' } : { before, after: [] };
  const grown = { ...into, ...union(into, fitOf([b])), members: into.members.includes(id) ? into.members : [...into.members, id] };
  const err = frameFault(grown, rest, moved) ?? nameFault(grown, into, rest, moved);
  if (err) return { err };
  const same = ['x', 'y', 'w', 'h'].every(k => grown[k] === into[k]) && grown.members === into.members;
  return { before, after: same ? [] : [grown] };
}

// ---- Layout presets (Edit layout) -----------------------------------------------------------------------------------------------
// Grid lays items out in rows, left to right, then down; Snake the same rows with every second row running right to left, so each item
// is beside the next. Pure: nothing here changes the order of the cards (the caller keeps the lane order as it is).
const GAP = 24, ROW_GAP = 48; // ROW_GAP clears the name above a frame
const colsOf = (n, max) => Math.max(1, Math.min(max, Math.ceil(Math.sqrt(n))));
// items: [{ id, w, h }] in order -> { at: { id: { x, y } }, w, h } from (0, 0).
export function flowRows(items, kind, { cols = colsOf(items.length, 4), gx = GAP, gy = ROW_GAP } = {}) {
  const rows = []; for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
  const colW = Array.from({ length: cols }, () => 0), at = {};
  const vis = (r, c) => (kind === 'snake' && r % 2 ? cols - 1 - c : c);
  rows.forEach((row, r) => row.forEach((it, c) => { colW[vis(r, c)] = Math.max(colW[vis(r, c)], it.w); }));
  const xs = colW.map((_, i) => colW.slice(0, i).reduce((a, w) => a + w + gx, 0));
  let y = 0;
  rows.forEach((row, r) => { row.forEach((it, c) => { at[it.id] = { x: xs[vis(r, c)], y }; }); y += Math.max(...row.map(i => i.h)) + gy; });
  return { at, w: xs.at(-1) + colW.at(-1), h: Math.max(0, y - gy) };
}
// A frame's members laid out inside it, the frame fitted round them: { frame: {x, y, w, h}, spots: { id: [x, y] } } with its top left at (x, y).
function inFrame(f, members, boxes, kind, x, y) {
  const mine = members.map(k => ({ id: k, ...boxes.get(k) })), r = flowRows(mine, kind, { cols: colsOf(mine.length, 3), gx: GAP, gy: GAP });
  return { frame: { ...f, x, y, w: r.w + 2 * PAD, h: r.h + 2 * PAD }, spots: Object.fromEntries(mine.map(m => [m.id, [x + PAD + r.at[m.id].x, y + PAD + r.at[m.id].y]])) };
}
// kind: 'grid' | 'snake'. order: card ids in slot order. boxes: every card now. frames: the frames now. selected: the cards picked (empty: the whole work stream).
// Answers { spots: { id: [x, y] }, frames: [frame at its new place] }, or { err }. Nothing it answers overlaps.
export function presetLayout(kind, { order, boxes, frames, selected = [] }) {
  const rank = new Map(order.map((k, i) => [k, i])), rk = k => rank.get(k) ?? Infinity;
  const sel = new Set(selected.filter(k => boxes.has(k)));
  const whole = !sel.size, spots = {}, out = [];
  const touched = whole ? frames : frames.filter(f => f.members.some(k => sel.has(k)));
  const inside = new Set(frames.flatMap(f => f.members));
  const loose = [...(whole ? boxes.keys() : sel)].filter(k => !inside.has(k)).sort((a, b) => rk(a) - rk(b));
  const sized = touched.map(f => ({ f, ...inFrame(f, [...f.members].filter(k => boxes.has(k)).sort((a, b) => rk(a) - rk(b)), boxes, kind, 0, 0) }));
  if (whole) {
    const all = [...boxes.values(), ...frames], x0 = Math.min(...all.map(b => b.x)), y0 = Math.min(...all.map(b => b.y));
    const items = [...loose.map(k => ({ id: k, w: boxes.get(k).w, h: boxes.get(k).h, o: rk(k) })), ...sized.map(z => ({ id: `frame:${z.f.id}`, w: z.frame.w, h: z.frame.h, o: Math.min(...z.f.members.map(rk)), z }))].sort((a, b) => a.o - b.o);
    const r = flowRows(items, kind);
    for (const it of items) {
      const { x, y } = r.at[it.id];
      if (!it.z) { spots[it.id] = [x0 + x, y0 + y]; continue; }
      const q = inFrame(it.z.f, [...it.z.f.members].filter(k => boxes.has(k)).sort((a, b) => rk(a) - rk(b)), boxes, kind, x0 + x, y0 + y);
      Object.assign(spots, q.spots); out.push(q.frame);
    }
    return { spots, frames: out };
  }
  // Some cards: the frames they are in keep their top left and lay their cards out inside; the loose ones go in rows where they were.
  for (const z of sized) { const q = inFrame(z.f, [...z.f.members].filter(k => boxes.has(k)).sort((a, b) => rk(a) - rk(b)), boxes, kind, z.f.x, z.f.y); Object.assign(spots, q.spots); out.push(q.frame); }
  if (loose.length) {
    const items = loose.map(k => ({ id: k, w: boxes.get(k).w, h: boxes.get(k).h })), r = flowRows(items, kind);
    const x0 = Math.min(...items.map(i => boxes.get(i.id).x)), y0 = Math.min(...items.map(i => boxes.get(i.id).y));
    const others = [...[...boxes].filter(([k]) => !loose.includes(k) && !(k in spots)).map(([, b]) => b), ...frames.filter(f => !out.some(g => g.id === f.id)), ...out];
    let dy = 0; const hit = d => others.some(b => meets({ x: x0, y: y0 + d - HEAD, w: r.w, h: r.h + HEAD }, b));
    if (hit(0)) dy = Math.max(...others.map(b => b.y + b.h)) + ROW_GAP + HEAD - y0;
    for (const it of items) spots[it.id] = [x0 + r.at[it.id].x, y0 + dy + r.at[it.id].y];
  }
  const moved = new Map([...boxes].map(([k, b]) => [k, spots[k] ? { ...b, x: spots[k][0], y: spots[k][1] } : b]));
  const fr = frames.map(f => out.find(g => g.id === f.id) ?? f);
  for (const f of fr) { const err = frameFault(f, fr, moved); if (err) return { err }; }
  for (const [k, a] of moved) for (const [j, b] of moved) if (k < j && meets(a, b)) return { err: 'cards would overlap' };
  return { spots, frames: out };
}
