// The camera of the graph: where the view sits, per graph level, and how it moves.
// The maths (firstView, fitView, flyView, zoomView, resizeView) is pure: plain numbers in, a view { x, y, k } out.
// The rest applies a view to the canvas and glides it (flyTo, fitAll).
import { FLY_MS, FLY_SETTLE_MS, ZOOM_ROOM_MS } from '../core/timing.js';
import { syncSoon } from './pics.js';

export const TOP = 60; // the floating tools cover the top of the canvas: the graph starts below them
export const FIT_MIN = 0.25, ZOOM_MAX = 1.6, MIN_SEEN = 160;

// The one place the graph keeps state outside the page's store. It is per canvas, never persisted
// (the saved card layouts live in core/persist.js).
//   scopes    scope id ('all:<workstream>:...', 'plan:<id>') -> { view: {x, y, k} | null, fit, mem }
//             view is the camera of that level; fit is the first-view zoom floor (true = fit all, a number, or false);
//             mem is the remembered card positions (layout.stablePositions), forgotten by resetGraph.
//   cam       the camera of the graph last drawn: what flyTo and fitAll move with an eased glide
//             ({ st, pos, size, bb, W, H, world, box, vw, zoom, pinH, ms, t, overlayNode }); null before the first draw
//   lastScope the scope drawn last, so a change of level plays the enter fade
//   lastClick the last plain click on a card { id, t, el }, for the timed double-click fallback (input.js)
export const graphState = {
  scopes: new Map(),
  cam: null,
  lastScope: null,
  lastClick: { id: null, t: 0, el: null },
};

// A page that is not the graph holds no card of it: the camera and the last click keep the world they drew, and with it every node of it,
// until the next graph replaces them. On a 6,400-ticket board that is about 50,000 nodes kept for a page that shows 100.
// Each level also keeps the glide it last aimed (`flown.aim`). That function closes over the whole draw that made it, with every card
// node of the canvas, so it is dropped with the canvas: a view aimed at a canvas that is gone is aimed again by the next glide.
export function releaseGraph() {
  if (graphState.cam && !graphState.cam.box?.isConnected) { graphState.cam = null; for (const st of graphState.scopes.values()) st.flown = null; }
  if (graphState.lastClick.el && !graphState.lastClick.el.isConnected) graphState.lastClick = { id: null, t: 0, el: null };
}

const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

// ---- pure maths -----------------------------------------------------------------------------------------------------
// The box around placed cards, frames and a lane plan's box. y0 is 0 (the top of the graph), or higher when you moved a card
// above it: the world grows to hold every card, so Fit and the minimap show it.
export function boundsOf(rects, extra = []) {
  const pts = rects.concat(extra);
  return pts.length ? { x0: Math.min(...pts.map(p => p[0])), y0: Math.min(0, ...pts.map(p => p[1])), x1: Math.max(...pts.map(p => p[2])), y1: Math.max(...pts.map(p => p[3])) } : { x0: 0, y0: 0, x1: 1, y1: 1 };
}

// Fit the whole box in view: never above 100% and never below `floor`. `top`: where the canvas the eye sees starts (seenTop), so the
// box is framed in the room under the floating title, tools and meters and no card lies under them.
export function fitView(bb, W, H, floor = FIT_MIN, top = TOP) {
  const k = Math.min(1, Math.max(floor, Math.min((W - 80) / (bb.x1 - bb.x0), (H - top - 20) / (bb.y1 - bb.y0))));
  return { k, x: (W - (bb.x1 - bb.x0) * k) / 2 - bb.x0 * k, y: top + Math.max(0, (H - top - (bb.y1 - bb.y0) * k) / 2) - bb.y0 * k };
}

// The first view of a level. Fit when it fits; a big graph starts at its top left at 100% and pans, so card text stays
// readable (`fit`: true shows it all down to 25%, a number is the zoom floor). `focus` is the middle of the cards that
// run or wait for you: a big graph opens there. `top`: where the canvas the eye sees starts (seenTop), so no card opens under a float.
// `cards`: the placed cards ({x, y, h}); a tall graph opened on a card slides to the nearest height where no card lies across the band above `top`, and opens at its top when no height does (cards in rows fill that band at any height).
export function firstView(bb, W, H, fit = false, focus = null, top = TOP, cards = []) {
  const kw = (W - 80) / (bb.x1 - bb.x0), kh = (H - 80) / (bb.y1 - bb.y0);
  const k = Math.min(1, Math.max(Math.min(kw, kh), fit === true ? FIT_MIN : fit || 1));
  const wide = (bb.x1 - bb.x0) * k > W - 80;
  let view = { k, x: wide ? 40 - bb.x0 * k : (W - (bb.x1 - bb.x0) * k) / 2 - bb.x0 * k, y: (wide ? top : Math.max(top, (H - (bb.y1 - bb.y0) * k) / 2 * (kh >= k ? 1 : 0))) - bb.y0 * k };
  // A card to open on moves the view only along a side where the cards do not fit: a graph that is only wide keeps its top under
  // the floats, and a tall one centres the card in the canvas under them (the tools and meters can be ~200 px high at 1000 px).
  const tall = (bb.y1 - bb.y0) * k > H - top;
  if (wide && focus) view = { k, x: Math.min(40 - bb.x0 * k, W / 2 - focus.cx * k), y: tall ? Math.min(top - bb.y0 * k, (top + H) / 2 - focus.cy * k) : view.y };
  if (wide && focus && tall && cards.length) view.y = clearBand(view.y, k, top, H, focus, cards) ?? top - bb.y0 * k;
  return { view, wide };
}

// The nearest y (a tall graph's view) at which no card lies across the band from 0 to `top` (where the floating title, tools and meters
// cover the canvas) and the focus card still shows under it. Cards pile in rows, so a card edge laid on the band's edge clears it.
// null when no height does.
function clearBand(y, k, top, H, focus, cards) {
  const lies = v => cards.some(c => v + c.y * k < top && v + (c.y + c.h) * k > 0), keeps = v => v + focus.cy * k >= top && v + focus.cy * k <= H;
  const tries = cards.flatMap(c => [top - c.y * k, -(c.y + c.h) * k]).filter(v => keeps(v) && !lies(v));
  return tries.length ? tries.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a)) : null;
}

// Where a big graph opens: the middle of the card nearest the middle of the given cards ({x, y, w, h}). The plain mean of
// cards far apart lands on empty canvas, so the first view would show no card at all. null for no cards.
export function focusOf(boxes) {
  if (!boxes.length) return null;
  const mx = boxes.reduce((a, b) => a + b.x + b.w / 2, 0) / boxes.length, my = boxes.reduce((a, b) => a + b.y + b.h / 2, 0) / boxes.length;
  const mid = b => ({ cx: b.x + b.w / 2, cy: b.y + b.h / 2 }), d = b => (mid(b).cx - mx) ** 2 + (mid(b).cy - my) ** 2;
  return mid(boxes.reduce((a, b) => (d(b) < d(a) ? b : a)));
}

// The view that centres a card (and its open question beside it) at a readable zoom; null when the card is not placed.
// c: { pos, size, W, H, st: { view }, overlayNode, Wv?, Ht? }. Wv: the width the eye sees, left of an open pane (seenW); W when none.
// Ht: where the canvas the eye sees starts, under the floating title and tools (seenTop); 70 when not given.
export function flyView(c, id, k = null) {
  const p = c.pos.get(id), s = c.size.get(id); if (!p) return null;
  const W = Math.min(c.W, c.Wv ?? c.W);
  const q = c.pos.get('__q'), qs = c.size.get('__q');
  if (q && qs && c.overlayNode === id) {
    const x0 = Math.min(p.x, q.x), y0 = Math.min(p.y, q.y), x1 = Math.max(p.x + s.w, q.x + qs.w), y1 = Math.max(p.y + s.h, q.y + qs.h);
    const T = c.Ht ?? 70;
    const zq = k ?? Math.min(1.1, Math.max(0.5, Math.min(c.st.view.k < 0.85 ? 0.85 : c.st.view.k, (W - 80) / (x1 - x0), (c.H - T - 80) / (y1 - y0))));
    return { k: zq, x: W / 2 - ((x0 + x1) / 2) * zq, y: (c.H + T) / 2 - ((y0 + y1) / 2) * zq };
  }
  const z = k ?? Math.min(1.1, Math.max(c.st.view.k, 0.85));
  return { k: z, x: W / 2 - (p.x + s.w / 2) * z, y: c.H / 2 - (p.y + s.h / 2) * z };
}
// The width of the canvas the eye sees: the outcome pane (app.css .gside) lies over the canvas from its left edge to the right.
export function seenW(box) {
  const W = box.clientWidth, side = box.ownerDocument?.querySelector?.('.gside');
  if (!side?.getBoundingClientRect || !box.getBoundingClientRect) return W;
  const seen = Math.max(0, Math.min(W, side.getBoundingClientRect().left - box.getBoundingClientRect().left));
  return seen < MIN_SEEN ? W : seen; // a pane that leaves no room (a narrow window: it takes the full width) hides the graph, so the graph is arranged for the whole canvas and shows when the pane closes
}
// Where the canvas the eye sees starts: under the floating title, tools, beacon and meters strip of the graph (graph.css .gfloat, .gmtrs), plus a gap.
// Only the floats in the top half count: on a phone the tools sit at the foot, and the picked card and Undo sit low.
export function seenTop(box) {
  const top = box.getBoundingClientRect?.().top ?? 0, half = (box.clientHeight ?? Infinity) / 2;
  const fl = [...(box.closest?.('.graph')?.querySelectorAll('.gfloat, .gmtrs') ?? [])].map(e => e.getBoundingClientRect()).filter(r => r.top - top < half);
  return Math.max(70, ...fl.map(r => r.bottom - top + 12));
}

// Zoom at a pointer (px, py in canvas pixels) by a wheel delta: the point under the pointer stays put.
export function zoomView(v, px, py, deltaY) {
  const k2 = Math.min(ZOOM_MAX, Math.max(FIT_MIN, v.k * Math.exp(-deltaY * 0.01)));
  return { k: k2, x: px - ((px - v.x) / v.k) * k2, y: py - ((py - v.y) / v.k) * k2 };
}

// A card dragged near an edge of the canvas pans the view, so it can go farther than one screen in a single drag.
// px, py: the pointer in canvas pixels. Returns the pan of one frame [dx, dy]: 0 outside the edge band, faster nearer the edge.
export const EDGE = 48, EDGE_STEP = 18;
export function edgePan(px, py, W, H) {
  const one = (p, n) => (p < EDGE ? Math.ceil(((EDGE - Math.max(0, p)) / EDGE) * EDGE_STEP) : p > n - EDGE ? -Math.ceil(((EDGE - Math.max(0, n - p)) / EDGE) * EDGE_STEP) : 0);
  return [one(px, W), one(py, H)];
}

// A resized canvas keeps the view centred: the world point in the middle stays in the middle.
export const resizeView = (v, W0, H0, W1, H1) => ({ ...v, x: v.x + (W1 - W0) / 2, y: v.y + (H1 - H0) / 2 });

// ---- the canvas -----------------------------------------------------------------------------------------------------
// Put the camera's view on the world, the pinned lane names, the dot grid, the minimap's viewport and the zoom label.
export function apply(cam) {
  const { x, y, k } = cam.st.view, { box, world, vw, zoom, bb, ms, W, H } = cam;
  world.style.transform = `translate(${x}px,${y}px) scale(${k})`;
  world.style.setProperty?.('--gk', k); // the zoom, so an outcome card's notches keep one screen size (card.css)
  const ox = Math.max(0, -x / k); // lane names stay at the left edge while the graph pans under them
  for (const e of cam.pinH) e.style.transform = `translateX(${ox}px)`;
  box.classList.toggle('pinned-x', ox > 0);
  box.style.backgroundPosition = `${x}px ${y}px`;
  box.style.backgroundSize = `${18 * k}px ${18 * k}px`;
  const l = 6 + (-x / k - bb.x0) * ms, t = 6 + (-y / k - bb.y0) * ms;
  Object.assign(vw.style, { left: `${l}px`, top: `${t}px`, width: `${(W / k) * ms}px`, height: `${(H / k) * ms}px` });
  if (zoom) zoom.textContent = `${Math.round(k * 100)}%`;
  syncSoon(box, !cam.synced); cam.synced = true; // pictures near the canvas load, the others are freed: the first pass of a draw at once, a pan or zoom after it once the view rests
  // Notes and frame names keep a floor size on screen, so the room they take changes with the zoom: once a zoom settles away from the
  // one the cards were measured at, the graph is drawn again (render.js makeRoom), told by a 'gzoom' event.
  if (box._roomK !== undefined && Math.abs(box._roomK - k) > 0.01) { clearTimeout(box._zt); box._zt = setTimeout(() => { if (Math.abs(box._roomK - cam.st.view.k) > 0.01) box.dispatchEvent?.(new CustomEvent('gzoom', { bubbles: true })); }, ZOOM_ROOM_MS); }
}

// The canvas changed size (a window resize): nothing is rebuilt. A view that was moved stays centred, and the minimap's frame follows.
// Returns whether anything changed. Call it from a resize listener; drawGraph also calls it when a draw is skipped.
export function syncSize(box) {
  const c = graphState.cam;
  if (!c || c.box !== box) return false;
  const W = box.clientWidth, H = box.clientHeight;
  if (!W || !H || (W === c.W && H === c.H)) return false;
  // A first view nothing has moved is placed again for the new size: keeping its middle would push the top cards under the floating tools
  // when the canvas gets shorter (the What's new card docks under it just after the graph opens).
  if (c.place && c.st.first && c.st.view === c.st.first) c.st.view = c.st.first = c.place(W, H);
  else {
    const was = { W: c.W, H: c.H };
    c.W = W; c.H = H;
    if (!reaim(c)) c.st.view = resizeView(c.st.view, was.W, was.H, W, H);
  }
  c.W = W; c.H = H;
  apply(c);
  return true;
}
// The floats over the canvas changed height with the canvas the same size: a view glided to is aimed again for the room it has.
export function refit(box) {
  const c = graphState.cam;
  if (!c || c.box !== box || !reaim(c)) return false;
  apply(c);
  return true;
}
export const onResize = root => { const box = root?.querySelector?.('#graph-canvas'); return box ? syncSize(box) : false; };

// Fit the graph of one level in view again (used when the camera is not on screen, for example before a draw).
// Forget where a level's cards were (its saved layout was reset): the next draw places them by the flow again.
export const forgetPlaces = scope => { const st = graphState.scopes.get(scope); if (st) st.mem = null; };
export const resetGraph = scope => { const st = graphState.scopes.get(scope); if (st) { st.view = null; st.fit = true; st.mem = null; } };

// Glide the camera to a view. The world and the pinned heads ease together; a drag or a scroll takes over at once.
export function glide(v, ms = FLY_MS) {
  const cam = graphState.cam;
  if (!cam) return;
  if (!still()) { cam.box.classList.add('fly'); clearTimeout(cam.t); cam.t = setTimeout(() => graphState.cam?.box.classList.remove('fly'), ms + FLY_SETTLE_MS); }
  cam.st.view = v; apply(cam);
}
// Centre a node (by its node id) at a readable zoom. False when it is not on the canvas.
export function flyTo(id, { k = null } = {}) {
  return aimAt(c => flyView({ ...c, Wv: seenW(c.box), Ht: seenTop(c.box) }, id, k));
}
// Glide to the view `aim` gives for the camera as it is (a function of the camera, so it can be asked again at another canvas size). False when it gives none.
export function aimAt(aim) {
  const c = graphState.cam, v = c && aim(c);
  if (!v) return false;
  glide(v);
  c.st.flown = { aim, view: v, W: c.W, H: c.H, T: seenTop(c.box) }; // the room it was aimed at: a canvas of another size, or floats of another height, aim it again (reaim)
  return true;
}
// A view glided to and not moved since is aimed again for the canvas size now, where a glide at that size would put it, whichever came first, the resize or the glide. False when the view is not such a one.
export function reaim(c) {
  const f = c.st.flown;
  const T = f && seenTop(c.box);
  if (!f || c.st.view !== f.view || (f.W === c.W && f.H === c.H && f.T === T)) return false;
  c.fitQ?.();
  const v = f.aim(c);
  if (!v) return false;
  c.st.view = f.view = v; f.W = c.W; f.H = c.H; f.T = T;
  return true;
}
// Show the whole level: fit, never above 100% and never below 25%.
export function fitAll() {
  if (graphState.cam) glide(fitView(graphState.cam.bb, graphState.cam.W, graphState.cam.H, FIT_MIN, seenTop(graphState.cam.box)));
}
