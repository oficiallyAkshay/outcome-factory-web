// The canvas's pointer input: hover, drag to pan, scroll to zoom, click to pick, double-click to open, Move cards and Link;
// on an outcome graph also a click on a line to remove it. Cards move only in the Move cards mode: there a
// drag along the card's column reorders it, and a drag out of the column moves it freely; outside the mode a drag on a card pans.
// attachInput(box) puts the listeners on the canvas element ONCE (it survives every redraw; only its children are replaced).
// What they act on is the draw context `box._g`, which each draw (even a skipped one) swaps for the current one:
//   { cam, pos, size, byId, els, svg, world, arr: { on }, cb: { onPick, onOpen, onLink, onUnlink, onReorder, onArrange, onGroup }, light(id), picked(), rewire(id), rewireFrame(rect), portAt(id, side) }
// so a handler never holds a stale card map.
// Several cards at any time: on a graph whose moves are kept (onGroup), Cmd (Ctrl
// off a Mac)+drag draws a box and selects the cards it touches (Cmd+Shift adds them to the selection), Shift+click adds or removes
// one card, and a drag on a selected card moves them all, their lines with them; the drop keeps the move like a Move cards move.
// A group never reorders a column. Esc (ctl/keys.js) or a click on empty canvas clears the selection; it lives on the canvas element,
// so leaving the graph clears it too. A plain drag on empty canvas still pans and a drag from a notch still draws a line.
import { DOUBLE_CLICK_MS } from '../core/timing.js';
import { graphState, apply, zoomView, edgePan } from './camera.js';
import { snap8, canLink, curveD, freeSpot } from './layout.js';
import { SIGN_ROOM } from '../model/signs.js';

// A press that travels less than this is a click, not a pan: a trackpad press moves a few pixels.
const CLICK_SLOP = 6;
// The line under the pointer is lit (graph.css .whit.hot) from where the pointer is, never from :hover. A board update that
// draws the lines again gives new paths with no :hover until the pointer moves, and a card notch's touch ring sits over each
// line's end and takes the pointer there. The top element under the pointer counts, or a line under a notch's ring; a press
// on the notch dot itself still draws a new line.
export function wireAt(doc, x, y) {
  const [top, ...under] = doc?.elementsFromPoint?.(x, y) ?? [];
  if (top?.matches?.('path.whit')) return top;
  if (!top?.matches?.('.gn .port')) return null;
  const r = top.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? null : under.find(e => e.matches?.('path.whit')) ?? null;
}
const docOf = box => box.ownerDocument ?? globalThis.document;
export function lightWire(box, pt = box._pt) {
  if (!box.querySelector?.('path.whit')) return null; // only an outcome graph you edit has lines that take a click
  const w = pt ? wireAt(docOf(box), pt[0], pt[1]) : null;
  for (const p of box.querySelectorAll('path.whit.hot')) if (p !== w) p.classList.remove('hot');
  w?.classList.add('hot');
  return w;
}
const toWorld = (box, st, e) => { const r = box.getBoundingClientRect(), { x, y, k } = st.view; return [(e.clientX - r.left - x) / k, (e.clientY - r.top - y) / k]; };

// The card the pointer lights is box._hov. A pointer can go with no word to the page (another app comes to the front, the window loses
// the pointer), and a card can go from under it, so the light never waits for `pointerout` alone: it ends when the pointer leaves the
// canvas or the window, when the window loses the focus or is hidden, and at the first move that is on no card.
const lightCard = (box, id) => { if ((box._hov ?? null) === id) return; box._hov = id; box._g?.light(id ?? box._g.picked()); };
export function unlight(box = graphState.cam?.box) { if (!box || box.classList.contains('selecting')) return; lightCard(box, null); shutRoom(box); }
let watched = null;
function watchGone() {
  const w = globalThis.window ?? globalThis, d = globalThis.document;
  if (watched === d || !d?.addEventListener || !w.addEventListener) return; watched = d;
  w.addEventListener('blur', () => unlight());
  d.documentElement?.addEventListener('pointerleave', () => unlight());
  d.addEventListener('visibilitychange', () => { if (d.hidden) unlight(); });
}

export function attachInput(box) {
  if (box._gin) return;
  box._gin = true;
  const g = () => box._g;
  let drag = null;
  watchGone();

  // Hover lights a node, its wires and the nodes at their other ends. The picked node stays lit when the pointer leaves,
  // so the card open in the side pane is always the clear one, with its neighbours.
  // A card's lines open when the pointer comes onto the card itself (.oc), and stay open while it is anywhere on the card (`roomopen`):
  // a pointer that comes onto the note from below finds it where it was, so a double-click edits the note and never lands on a line.
  box.addEventListener('pointerover', e => { const n = e.target.closest?.('.gn'); if (n) { lightCard(box, n.dataset.id); if (!drag?.moved) { if (e.target.closest?.('.oc')) n.classList.add('roomopen'); openRoom(box, g(), n); } } });
  box.addEventListener('pointermove', e => { box._pt = [e.clientX, e.clientY]; lightWire(box); if (!drag && !e.buttons) lightCard(box, e.target?.closest?.('.gn')?.dataset.id ?? null); });
  box.addEventListener('pointerleave', () => { box._pt = null; lightWire(box); if (!drag) unlight(box); });
  box.addEventListener('pointerout', e => {
    const from = e.target.closest?.('.gn'), to = e.relatedTarget?.closest?.('.gn');
    if (from && to !== from && !box.classList.contains('selecting')) shutRoom(box); // a Cmd+drag box keeps the room it started in (boxSelect)
    if (from && !to) lightCard(box, null);
  });

  // Arrange and Link start in the capture phase, so they can stop a pan from starting.
  box.addEventListener('pointerdown', e => {
    const c = g(); if (!c || e.button) return;
    const { pos, svg, byId, cam } = c, st = cam.st;
    // Move cards: the card follows the pointer. While its left edge stays within half a card of its column and its middle
    // stays between the column's first and last card, it is a reorder: it keeps to the column, the others make room, and the
    // drop sets the order. Further to the side, above the top card or below the bottom one, it is a free move, snapped to 8px,
    // kept where it lands. A card with no column of outcomes to reorder in only moves freely. Near an edge of the canvas the
    // view pans under the card, so one drag can take it farther than one screen.
    if (c.cb.onGroup && (e.metaKey || e.ctrlKey) && !e.target.closest('.gn .port, .qnode, .gmini, a, .oc-sign, .oc-ghost')) { e.preventDefault(); e.stopPropagation(); return boxSelect(box, c, e); }
    // A frame (Move cards mode): a drag on it moves it with its cards; a drag on an edge sizes it. Its name and Remove stay clickable.
    const fr = c.arr?.on && c.cb.onFrame ? e.target.closest('.gfr') : null;
    if (fr && !e.target.closest('.gfr-x')) { e.preventDefault(); e.stopPropagation(); shutRoom(box); return frameDrag(box, c, e, fr, e.target.closest('.gfr-e')?.dataset.edge ?? ''); }
    if (c.arr?.on) {
      const el = e.target.closest('.gn'), id = el?.dataset.id;
      if (!el || !pos.has(id) || e.target.closest('.qnode') || e.shiftKey || groupOf(box, id)?.length > 1) return; // a group or Shift+click: the handler below
      e.preventDefault(); e.stopPropagation(); shutRoom(box);
      const [wx, wy] = toWorld(box, st, e), p0 = { ...pos.get(id) }, o = startOrder(c, el), half = (c.size.get(id)?.w ?? 0) / 2;
      el.classList.add('drag'); box.setPointerCapture(e.pointerId);
      let free = null, last = e, tick = null, into = null; // into: the frame the card's middle is dragged to, before it is set clear of the cards there
      const move = ev => {
        last = ev;
        const [mx, my] = toWorld(box, st, ev);
        // In the column, a spot that changes the order is a reorder; one that keeps the order is a free move, so a short
        // drag stays where it is dropped and never springs back to its old place. Past the top or bottom card it is a free move too.
        // A spot whose middle lies in another frame than the card's own (or out of its own) is a drop in or out of a frame: a free move.
        const cx = p0.x + mx - wx + half, cy = p0.y + my - wy + (c.size.get(id)?.h ?? 0) / 2, at = frameAt(c, cx, cy), own = c.frames?.find(f => f.members.includes(id)) ?? null;
        if (o && at === own && Math.abs(mx - wx) < half && inColumn(o, my - wy)) { pos.set(id, p0); moveOrder(o, my - wy); if (o.to !== o.from) { free = null; el.style.left = `${p0.x}px`; return c.rewire(id); } }
        if (o) moveOrder(o, 0);
        into = at?.id ?? null;
        free = clearSpot(c, id, { x: snap8(p0.x + mx - wx), y: snap8(p0.y + my - wy) }); pos.set(id, free); el.style.left = `${free.x}px`; el.style.top = `${free.y}px`; c.rewire(id);
      };
      const frame = globalThis.requestAnimationFrame ?? (f => setTimeout(f, 16)), stop = globalThis.cancelAnimationFrame ?? clearTimeout;
      const pan = () => {
        tick = null;
        const r = box.getBoundingClientRect(), [dx, dy] = edgePan(last.clientX - r.left, last.clientY - r.top, c.cam.W, c.cam.H);
        if (!dx && !dy) return;
        st.view = { ...st.view, x: st.view.x + dx, y: st.view.y + dy }; st.touched = true; apply(c.cam); move(last);
        tick = frame(pan);
      };
      const onMove = ev => { move(ev); if (!tick) tick = frame(pan); };
      const up = () => {
        box.removeEventListener('pointermove', onMove); box.removeEventListener('pointerup', up); el.classList.remove('drag');
        if (tick) { stop(tick); tick = null; }
        if (free && free.x === p0.x && free.y === p0.y) free = null; // dropped on its own place: nothing to keep
        if (free) { if (o) endOrder(o, null, true); c.cb.onArrange?.(id, [free.x, free.y], c.size.get(id), into); }
        else if (o) endOrder(o, c);
      };
      box.addEventListener('pointermove', onMove); box.addEventListener('pointerup', up); return;
    }
    // Link: drag from a notch to a notch on the other side of another card.
    const port = e.target.closest('.gn .port');
    if (!port || !c.cb.onLink || wireAt(docOf(box), e.clientX, e.clientY)) return; // a press on a lit line's end removes the line
    const el = port.closest('.gn'), a = byId.get(el.dataset.id), side = port.classList.contains('in') ? 'in' : 'out', want = side === 'in' ? 'out' : 'in';
    if (!canLink(a, { id: '', kind: 'ticket', key: 'x' })) return;
    e.preventDefault(); e.stopPropagation();
    box.setPointerCapture(e.pointerId); box.classList.add('linking'); box.dataset.want = want; el.classList.add('src');
    const ghost = document.createElementNS('http://www.w3.org/2000/svg', 'path'); ghost.setAttribute('class', 'ghostw'); svg.append(ghost);
    let tgt = null; const from = c.portAt(a.id, side);
    const move = ev => {
      const at = toWorld(box, st, ev); for (const q of box.querySelectorAll('.port.hot')) q.classList.remove('hot');
      const hit = document.elementsFromPoint(ev.clientX, ev.clientY).map(x => x.closest?.('.gn:not(.src)')).find(x => x && canLink(a, byId.get(x.dataset.id)));
      tgt = hit ? byId.get(hit.dataset.id) : null; hit?.querySelector(`.port.${want}`)?.classList.add('hot');
      const end = tgt ? c.portAt(tgt.id, want) : at;
      ghost.setAttribute('d', side === 'out' ? curveD(from, end) : curveD(end, from));
    };
    const up = () => {
      box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up);
      ghost.remove(); box.classList.remove('linking'); delete box.dataset.want; el.classList.remove('src'); for (const q of box.querySelectorAll('.port.hot')) q.classList.remove('hot');
      if (tgt) c.cb.onLink(side === 'out' ? { blocker: a, blocked: tgt } : { blocker: tgt, blocked: a });
    };
    box.addEventListener('pointermove', move); box.addEventListener('pointerup', up);
  }, true);

  // Drag to pan (a drag on a card too: cards move only in the Move cards mode, above), scroll to zoom at the pointer, click to
  // pick, double-click to open (on a card's note: to edit it). On an outcome graph a click on a line removes it.
  box.addEventListener('pointerdown', e => {
    if (e.button || e.defaultPrevented || e.target.closest('.gmini, a, .oc-sign, .gfr-head, .qcode') || !g()) return; // the sign on a card is its own button; a frame's name and Remove are their own
    const node = e.target.closest('.gn'), group = groupOf(box, node?.dataset.id);
    drag = { x: e.clientX, y: e.clientY, v: { ...g().cam.st.view }, moved: false, node, wire: wireAt(docOf(box), e.clientX, e.clientY), cam: g().cam, shift: e.shiftKey, group: group && { ids: group }, note: !!e.target.closest('.gnote') };
  });
  box.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) > CLICK_SLOP) {
      drag.moved = true; box.setPointerCapture(e.pointerId); box.classList.add(drag.group ? 'grouping' : 'panning');
      if (drag.group) { shutRoom(box); drag.group.p0 = new Map(drag.group.ids.map(k => [k, { ...g().pos.get(k) }])); } // the start spots with the hovered card's lines shut
      docOf(box)?.getSelection?.()?.removeAllRanges?.(); // a pan never leaves card text selected
    }
    if (!drag.moved) return;
    if (drag.group) return moveGroup(g(), drag.group, dx / drag.v.k, dy / drag.v.k);
    const cam = g()?.cam ?? drag.cam;
    cam.st.view = { ...drag.v, x: drag.v.x + dx, y: drag.v.y + dy }; cam.st.touched = true; apply(cam);
  });
  box.addEventListener('pointerup', () => {
    const d = drag; drag = null; box.classList.remove('panning', 'grouping');
    if (!d || !g()) return;
    const c = g();
    if (d.moved) return d.group && dropGroup(c, d.group);
    if (d.shift && d.node && c.cb.onGroup && c.pos.has(d.node.dataset.id)) return toggleSel(box, d.node.dataset.id);
    if (!d.node && !d.wire) clearSel(box); // a click on empty canvas clears the selection
    if (d.wire && c.cb.onUnlink) { const from = c.byId.get(d.wire.dataset.a), to = c.byId.get(d.wire.dataset.b); if (from && to) return c.cb.onUnlink({ from, to }); }
    if (d.note) { graphState.lastClick = { id: null, t: 0, el: null }; return; } // a click on a note picks nothing (no pane over it); its double-click edits it
    const id = d.node?.dataset.id, t = performance.now(), last = graphState.lastClick;
    if (id && last.id === id && t - last.t < DOUBLE_CLICK_MS) {
      // The second click of a double. If the card is still the same element, the browser sends its own `dblclick`
      // and that opens it, so this click only waits for it. If a pick redrew the page and REPLACED the card between
      // the clicks, the browser sees two different elements and sends no `dblclick`: then the timed check opens it.
      if (last.el?.isConnected) return;
      graphState.lastClick = { id: null, t: 0, el: null };
      box._openedAt = t;
      return c.cb.onOpen?.(c.byId.get(id));
    }
    graphState.lastClick = { id, t, el: d.node ?? null };
    c.cb.onPick?.(id ? c.byId.get(id) : null);
  });
  box.addEventListener('pointercancel', () => { const d = drag; drag = null; box.classList.remove('panning', 'grouping'); if (d?.moved && d.group) moveGroup(g(), d.group, 0, 0); });
  box.addEventListener('dblclick', e => {
    const id = e.target.closest?.('.gn')?.dataset.id, c = g();
    if (!id || !c || e.target.closest('a, .tsz')) return; // a text size button is its own
    if (e.target.closest('.gnote')) { if (c.cb.onNote && !e.target.closest('.gnote.edit, .gnote.add')) c.cb.onNote(id); return; } // a note is edited, its card stays shut
    if (performance.now() - (box._openedAt ?? -Infinity) < DOUBLE_CLICK_MS) return; // the timed fallback already opened it
    graphState.lastClick = { id: null, t: 0, el: null };
    c.cb.onOpen?.(c.byId.get(id));
  });
  box.addEventListener('wheel', e => {
    e.preventDefault();
    const cam = g()?.cam; if (!cam) return;
    const st = cam.st;
    if (!e.ctrlKey && !e.metaKey) { st.view = { ...st.view, x: st.view.x - e.deltaX, y: st.view.y - e.deltaY }; st.touched = true; return apply(cam); } // scroll moves; pinch (ctrl) or cmd-scroll zooms
    const r = box.getBoundingClientRect();
    st.view = zoomView(st.view, e.clientX - r.left, e.clientY - r.top, e.deltaY); st.touched = true;
    apply(cam);
  }, { passive: false });
}

// Reorder (in the Move cards mode): the card follows the pointer up or down its column (the cards with its left edge), and the others in the column
// make room. On release the column's new order goes to onReorder; a drop at its own place sends nothing.
const ROOM = 26; // the gap the flow keeps between two cards of a column (layout.js flow GY)
function startOrder(c, node) {
  const id = node?.dataset.id, n = id && c?.byId.get(id), p = n && c.pos.get(id);
  if (!c?.cb.onReorder || !p || n.kind !== 'outcome' || n.parked) return null;
  const col = [...c.pos].filter(([k, q]) => Math.round(q.x) === Math.round(p.x) && c.byId.get(k)?.kind === 'outcome' && !c.byId.get(k).parked).sort((a, b) => a[1].y - b[1].y).map(([k]) => k);
  if (col.length < 2) return null;
  node.classList.add('drag'); node.closest('.gcanvas')?.classList.add('ordering');
  const last = col.at(-1);
  return { c, id, col, from: col.indexOf(id), to: col.indexOf(id), y0: p.y, h: c.size.get(id).h, room: c.size.get(id).h + postOf(c, id) + ROOM, el: node, top: c.pos.get(col[0]).y, bottom: c.pos.get(last).y + c.size.get(last).h };
}
// The room a signed card's post takes above it (render.js withPost): the reorder leaves it clear, so the post never lies on a card.
const postOf = (c, id) => (c.byId.get(id)?.card?.signed ? SIGN_ROOM : 0);
// The free spot nearest `want` where the card, and the post of each signed card, covers no other card or post.
function clearSpot(c, id, want) {
  const pos = new Map(), size = new Map(), up = k => postOf(c, k);
  for (const [k, q] of c.pos) { pos.set(k, { x: q.x, y: q.y - up(k) }); const z = c.size.get(k); if (z) size.set(k, { w: z.w, h: z.h + up(k) }); }
  const f = freeSpot(id, { x: want.x, y: want.y - up(id) }, pos, size);
  return { x: f.x, y: f.y + up(id) };
}
// Each card's shift while `o.id` goes from `from` to `to`: the cards it passes make room for it, its post included.
const shiftOf = (o, i) => (o.from < o.to && i > o.from && i <= o.to ? -o.room : o.from > o.to && i >= o.to && i < o.from ? o.room : 0);
// Where the moved card sits in the gap the others leave: below the card it passes going down, in the place (post included) of the
// card it passes going up.
const slotOf = o => { const at = o.col[o.to], p = o.c.pos.get(at); return o.to > o.from ? p.y + o.c.size.get(at).h - o.h : p.y - postOf(o.c, at) + postOf(o.c, o.id); };
// The dragged card's middle is still between the top of the column's first card and the bottom of its last.
const inColumn = (o, dyw) => { const mid = o.y0 + dyw + o.h / 2; return mid >= o.top && mid <= o.bottom; };
function moveOrder(o, dyw) {
  const { c, id, col, from, h } = o, mid = o.y0 + dyw + h / 2;
  o.to = col.filter(k => k !== id && c.pos.get(k).y + c.size.get(k).h / 2 < mid).length;
  // The card sits in the gap the others leave for it, never over them. A drag that keeps the order follows the pointer (input.js
  // treats it as a free move).
  o.el.style.top = `${o.to === from ? o.y0 + dyw : slotOf(o)}px`;
  col.forEach((k, i) => {
    if (k === id) return;
    const shift = shiftOf(o, i), e = c.els.get(k); if (e) e.style.translate = shift ? `0 ${shift}px` : '';
  });
}
// kept: the card was moved freely out of its column, so it stays where it was dropped.
// A reorder ends with every card of the column already in its new slot (the shift each one shows becomes its place, the dropped
// card takes the slot they left), so no frame between the drop and the next draw shows two cards on each other.
function endOrder(o, c, kept = false) {
  const { c: g, col, from, to } = o, moved = !kept && !!c && to !== from;
  col.forEach((k, i) => {
    const e = g.els.get(k); if (!e) return;
    if (moved && k !== o.id) e.style.top = `${g.pos.get(k).y + shiftOf(o, i)}px`;
    e.style.translate = '';
  });
  o.el.classList.remove('drag'); o.el.closest('.gcanvas')?.classList.remove('ordering');
  if (kept) return;
  if (!moved) { o.el.style.top = `${o.y0}px`; return; }
  o.el.style.top = `${slotOf(o)}px`;
  const keys = col.filter(k => k !== o.id); keys.splice(to, 0, o.id);
  c.cb.onReorder({ moved: c.byId.get(o.id).key, col: keys.map(k => c.byId.get(k).key) });
}

// A hovered card's open lines make room: the cards below it in its column move down by what the lines
// add, with their wires, and go back when the pointer leaves the card. An open list never lies over another card.
// Not in the Move cards mode: there a card's lines stay shut (card.css .arranging).
export function openRoom(box, c, el) {
  try { openRoomAt(box, c, el); } catch (err) {
    // A failed open leaves the card as it is: nothing is half moved, and the fault names the room and the state it met.
    try { box._room = null; } catch { /* the box itself is gone */ }
    console.warn('openRoom failed', { room: el?.dataset?.id ?? null, arranging: !!c?.arr?.on, cards: c?.pos?.size ?? null, held: box?._room?.id ?? null, error: String(err?.message ?? err) });
  }
}
function openRoomAt(box, c, el) {
  const id = el?.dataset?.id, p = c?.pos.get(id), z = c?.size.get(id);
  if (box._room?.c === c && box._room.id === id) return;
  shutRoom(box, el);
  if (!p || !z || c.arr?.on || !el.getBoundingClientRect) return;
  const r = el.getBoundingClientRect(), k = c.cam?.st.view.k || 1;
  const lists = [...(el.querySelectorAll?.('.oc-rows') ?? [])].map(x => x.getBoundingClientRect()).filter(b => b.height > 0);
  const dy = Math.ceil((Math.max(r.bottom, ...lists.map(b => b.bottom)) - r.top) / k - z.h); // the open card's height (its lines in its flow, or over the canvas) past its height at rest
  if (dy <= 0) return;
  const moved = [];
  for (const [o, q] of c.pos) {
    const s = c.size.get(o), e = c.els.get(o);
    if (o === id || !s || !e || q.y < p.y + z.h || q.x >= p.x + z.w || q.x + s.w <= p.x) continue; // below the card, in its column
    moved.push([o, q]); c.pos.set(o, { ...q, y: q.y + dy }); e.style.top = `${q.y + dy}px`;
  }
  for (const [o] of moved) c.rewire(o);
  box._room = { c, id, dy, moved };
}
export function shutRoom(box, keep = null) {
  for (const e of box.querySelectorAll?.('.gn.roomopen') ?? []) if (e !== keep) e.classList.remove('roomopen');
  const m = box._room; if (!m) return;
  box._room = null;
  if (box._g !== m.c) return; // a draw since then laid every card afresh
  for (const [o, q] of m.moved) { if (m.c.pos.get(o)?.y !== q.y + m.dy) continue; m.c.pos.set(o, q); const e = m.c.els.get(o); if (e) e.style.top = `${q.y}px`; m.c.rewire(o); }
}

// ---- Several cards -----------------------------------------------------------------------------------------------------------
// The selection is a Set of card ids on the canvas element (box._sel), marked by the class `msel`. markSel(box) marks it again
// after a draw and drops the cards that are gone; a draw of another level (render.js) clears it.
export function markSel(box) {
  const c = box._g, s = box._sel;
  if (s && c) for (const k of [...s]) if (!c.els.has(k)) s.delete(k);
  if (!s?.size) box._sel = null;
  for (const [k, e] of c?.els ?? []) e.classList.toggle('msel', !!box._sel?.has(k));
  box.closest?.('.gbody')?.classList.toggle('multi', (box._sel?.size ?? 0) >= 2); // the floating Frame button shows with two cards or more
}
export function clearSel(box) { if (!box?._sel) return false; box._sel = null; markSel(box); return true; }
// Esc clears the selection of the graph on the page; says whether there was one, so the key goes on to the next thing when not.
export const clearSelection = () => clearSel(graphState.cam?.box);
function toggleSel(box, id) {
  const s = box._sel ?? new Set();
  if (s.has(id)) s.delete(id); else s.add(id);
  box._sel = s; markSel(box);
}
// The cards a drag from card `id` moves together: the selection, when it holds the card and this graph keeps moves; else null.
const groupOf = (box, id) => (id && box._g?.cb.onGroup && box._sel?.has(id) ? [...box._sel].filter(k => box._g.pos.has(k)) : null);
// Cmd+drag: a box from the press to the pointer, in world pixels; every card it touches is selected as the box grows.
function boxSelect(box, c, e) {
  const st = c.cam.st, [x0, y0] = toWorld(box, st, e), keep = e.shiftKey ? [...(box._sel ?? [])] : [];
  const rect = docOf(box)?.createElement?.('div');
  if (rect) { rect.className = 'gselbox'; c.world?.append(rect); }
  box.setPointerCapture(e.pointerId); box.classList.add('selecting');
  // A hovered card's open lines and the room below them stay while the box is drawn (the pointer capture ends its hover): the box
  // selects what is drawn, and nothing jumps under the pointer. They shut when the box ends; a card still under the pointer opens again.
  const held = box._room && c.els.get(box._room.id); held?.classList.add('roomopen');
  const move = ev => {
    const [x1, y1] = toWorld(box, st, ev), r = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
    if (rect) Object.assign(rect.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    const hit = [...c.pos].filter(([k, p]) => { const z = c.size.get(k), h = (z?.h ?? 0) + (held && box._room?.id === k ? box._room.dy : 0); return c.els.has(k) && z && p.x < r.x + r.w && r.x < p.x + z.w && p.y < r.y + r.h && r.y < p.y + h; }).map(([k]) => k); // the held card with its open lines
    box._sel = new Set([...keep, ...hit]); markSel(box);
  };
  const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.classList.remove('selecting'); rect?.remove(); held?.classList.remove('roomopen'); shutRoom(box); };
  box.addEventListener('pointermove', move); box.addEventListener('pointerup', up);
}
// Each selected card follows the pointer by the same step, snapped to 8px, so the group keeps its shape; its lines follow.
function moveGroup(c, gr, dxw, dyw) {
  if (!c) return;
  const dx = snap8(dxw), dy = snap8(dyw);
  for (const k of gr.ids) { const p0 = gr.p0.get(k), p = { x: p0.x + dx, y: p0.y + dy }, e = c.els.get(k); c.pos.set(k, p); if (e) { e.style.left = `${p.x}px`; e.style.top = `${p.y}px`; } }
  for (const k of gr.ids) c.rewire(k);
  gr.d = [dx, dy];
}
// The drop keeps every card of the group where it landed, in one change (one Cmd+Z takes it back).
function dropGroup(c, gr) {
  if (!gr.d || (!gr.d[0] && !gr.d[1])) return;
  c.cb.onGroup(Object.fromEntries(gr.ids.map(k => [k, [c.pos.get(k).x, c.pos.get(k).y]])), Object.fromEntries(gr.ids.map(k => [k, c.size.get(k)])));
}

// ---- Frames (Move cards mode) ----------------------------------------------------------------------------------------------------
// A drag on a frame moves it and every card in it by the same step, snapped to 8px; a drag on an edge (n, s, e, w or a corner) moves
// that edge. The drop goes to onFrame, which keeps it or refuses it (model/frames.js); a refused one is drawn back where it was.
const MIN = 48;
// The frame whose area holds the world point (x, y), or null.
const frameAt = (c, x, y) => c.frames?.find(f => x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h) ?? null;
export function frameDrag(box, c, e, el, edge) {
  const f = c.frames?.find(q => q.id === el.dataset.frame); if (!f) return;
  const st = c.cam.st, [x0, y0] = toWorld(box, st, e), cards = f.members.filter(k => c.pos.has(k)), p0 = new Map(cards.map(k => [k, { ...c.pos.get(k) }]));
  box.setPointerCapture?.(e.pointerId); el.classList.add('drag');
  let out = null;
  const move = ev => {
    const [x1, y1] = toWorld(box, st, ev), dx = snap8(x1 - x0), dy = snap8(y1 - y0);
    if (edge) {
      const w = Math.max(MIN, f.w + (edge.includes('e') ? dx : edge.includes('w') ? -dx : 0)), h = Math.max(MIN, f.h + (edge.includes('s') ? dy : edge.includes('n') ? -dy : 0));
      out = { x: edge.includes('w') ? f.x + f.w - w : f.x, y: edge.includes('n') ? f.y + f.h - h : f.y, w, h };
      c.rewireFrame?.({ id: f.id, ...out });
      return Object.assign(el.style, { left: `${out.x}px`, top: `${out.y}px`, width: `${out.w}px`, height: `${out.h}px` });
    }
    out = [dx, dy];
    Object.assign(el.style, { left: `${f.x + dx}px`, top: `${f.y + dy}px` });
    for (const [k, p] of p0) { const q = { x: p.x + dx, y: p.y + dy }, ce = c.els.get(k); c.pos.set(k, q); if (ce) { ce.style.left = `${q.x}px`; ce.style.top = `${q.y}px`; } }
    for (const k of cards) c.rewire(k);
    c.rewireFrame?.({ ...f, x: f.x + dx, y: f.y + dy });
  };
  const up = () => {
    box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); el.classList.remove('drag');
    if (!out) return;
    if (edge) return c.cb.onFrame({ id: f.id, rect: out });
    for (const [k, p] of p0) c.pos.set(k, p); // the controller measures from where the cards were; the next draw puts them where it kept them
    if (out[0] || out[1]) c.cb.onFrame({ id: f.id, dx: out[0], dy: out[1] });
  };
  box.addEventListener('pointermove', move); box.addEventListener('pointerup', up);
}
