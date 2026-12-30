// The graph's split: layout (pure), camera maths, the canvas input attached once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flow, nest, laneFlow, CARD } from '../web/graph/layout.js';
import { graphState, fitView, firstView, focusOf, flyView, seenW, seenTop, zoomView, resizeView, boundsOf, onResize, apply, aimAt, reaim } from '../web/graph/camera.js';
import { attachInput } from '../web/graph/input.js';

const node = (id, stage = 'ready') => ({ id, key: id, kind: 'ticket', stage });
const sizes = ids => new Map(ids.map((id, i) => [id, { w: 212, h: 60 + (i % 3) * 20 }]));
const data = () => ({
  nodes: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(id => node(id)),
  links: [{ source: 'a', target: 'b' }, { source: 'a', target: 'c' }, { source: 'b', target: 'd' }, { source: 'c', target: 'd' }, { source: 'e', target: 'f' }],
});

test('the flow gives the same places for the same data and sizes', () => {
  const d = data(), s = sizes(d.nodes.map(n => n.id));
  assert.deepEqual([...flow(d, s).pos], [...flow(data(), s).pos]);
});

test('no two cards in a column overlap, and every node is placed', () => {
  const d = data(), s = sizes(d.nodes.map(n => n.id)), { pos } = flow(d, s);
  assert.equal(pos.size, d.nodes.length);
  const ids = [...pos.keys()];
  for (const a of ids) for (const b of ids) {
    if (a >= b || pos.get(a).x !== pos.get(b).x) continue;
    const p = pos.get(a), q = pos.get(b);
    assert.ok(p.y + s.get(a).h <= q.y || q.y + s.get(b).h <= p.y, `${a} and ${b} overlap`);
  }
});

test('groups of nodes that wait on each other stack biggest first; loose nodes come last', () => {
  const d = data(), { pos } = flow(d, sizes(d.nodes.map(n => n.id)));
  const top = ids => Math.min(...ids.map(id => pos.get(id).y));
  assert.ok(top(['a', 'b', 'c', 'd']) < top(['e', 'f']), 'the group of four is above the group of two');
  assert.ok(top(['e', 'f']) < top(['g', 'h']), 'loose nodes sit below the groups');
});

test('a card sits right of what it waits on', () => {
  const d = data(), { pos } = flow(d, sizes(d.nodes.map(n => n.id)));
  assert.ok(pos.get('b').x > pos.get('a').x && pos.get('d').x > pos.get('b').x);
});

test('outcome frames come out biggest-fit first with their tickets inside them', () => {
  const nodes = [{ ...node('t1'), frame: 'F1' }, { ...node('t2'), frame: 'F1' }, { ...node('t3'), frame: 'F2' }];
  const d = { nodes, links: [], frames: [{ id: 'F1' }, { id: 'F2' }] };
  const { pos, frames } = nest(d, sizes(['t1', 't2', 't3']), 1200);
  assert.equal(frames.length, 2);
  for (const n of nodes) { const f = frames.find(x => x.id === n.frame), p = pos.get(n.id); assert.ok(p.x >= f.x && p.x < f.x + f.w && p.y >= f.y && p.y < f.y + f.h, n.id); }
});

test('lane cards sit on a shared column grid', () => {
  const ids = ['A', 'B', 'C'], byId = new Map(ids.map(id => [id, node(id)])), s = sizes(ids);
  const out = laneFlow(ids, [{ source: 'A', target: 'B' }], byId, s);
  const pitch = CARD.outcome + Math.round(CARD.outcome * 0.42);
  for (const p of out.values()) assert.equal(p.x % pitch, 0);
});

test('fit never goes above 100%, and a small graph is centred', () => {
  const small = { x0: 0, y0: 0, x1: 200, y1: 100 };
  const v = fitView(small, 1000, 800);
  assert.equal(v.k, 1);
  assert.equal(v.x, 400);
  const big = fitView({ x0: 0, y0: 0, x1: 4000, y1: 3000 }, 1000, 800);
  assert.ok(big.k < 1 && big.k >= 0.25);
  assert.equal(fitView({ x0: 0, y0: 0, x1: 90000, y1: 90000 }, 1000, 800).k, 0.25);
  assert.equal(firstView(small, 1000, 800).view.k, 1);
  assert.equal(firstView({ x0: 0, y0: 0, x1: 4000, y1: 3000 }, 1000, 800).wide, true);
});

test('the first view starts the cards under the floats at the top, so the title, the needs-you chip and the meters cover no card', () => {
  const tall = { x0: 0, y0: 0, x1: 200, y1: 700 }, wide = { x0: 0, y0: 0, x1: 4000, y1: 3000 };
  assert.equal(firstView(tall, 1000, 800, false, null, 230).view.y, 230, 'a graph that fits starts under the floats');
  assert.equal(firstView(wide, 1000, 800, false, null, 230).view.y, 230, 'a big graph starts under the floats');
  assert.equal(firstView(wide, 1000, 800, false, { cx: 100, cy: 50 }, 230).view.y, 230, 'a big graph opened on a card near its top too');
  assert.equal(firstView(tall, 1000, 800).view.y, 60, 'no top given: the old band');
  // 1000 px wide (the demo's games stream): the cards are only wider than the window, and the tools and meters end 209 px down.
  const onlyWide = { x0: 0, y0: 0, x1: 1016, y1: 500 };
  assert.equal(firstView(onlyWide, 1000, 716, false, { cx: 800, cy: 300 }, 209).view.y, 209, 'a graph wider than the window but not taller than the seen canvas starts under the floats, whatever card it opens on');
  assert.equal(firstView(wide, 1000, 800, false, { cx: 100, cy: 2000 }, 230).view.y, 515 - 2000, 'a tall graph centres its card in the canvas under the floats');
});

test('where the seen canvas starts counts only the floats at the top: the bar at the foot of a phone pushes nothing down', () => {
  const rect = (top, bottom) => ({ getBoundingClientRect: () => ({ top, bottom }) });
  const floats = [rect(112, 150), rect(160, 210), rect(820, 880)];
  const box = { getBoundingClientRect: () => ({ top: 100 }), clientHeight: 800, closest: () => ({ querySelectorAll: () => floats }) };
  assert.equal(seenTop(box), 122, 'under the chip that ends 110 px down, plus a gap; the float at the foot is left out');
});

test('a big graph opens on a card that runs, never on the empty middle between far cards', () => {
  const far = [{ x: 0, y: 0, w: 200, h: 100 }, { x: 9000, y: 4000, w: 200, h: 100 }, { x: 4000, y: 300, w: 200, h: 100 }];
  const f = focusOf(far);
  assert.ok(far.some(b => f.cx >= b.x && f.cx <= b.x + b.w && f.cy >= b.y && f.cy <= b.y + b.h), `the focus ${f.cx},${f.cy} is inside a card`);
  assert.deepEqual(focusOf(far), { cx: 4100, cy: 350 }); // the card nearest the middle of them all
  assert.equal(focusOf([]), null);
});

test('flyTo centres the card at a readable zoom', () => {
  const c = { pos: new Map([['a', { x: 500, y: 300 }]]), size: new Map([['a', { w: 200, h: 100 }]]), W: 1000, H: 800, st: { view: { k: 0.5, x: 0, y: 0 } }, overlayNode: null };
  const v = flyView(c, 'a');
  assert.equal(v.k, 0.85);
  assert.equal(v.x + 600 * v.k, 500); // the card's middle lands in the middle of the canvas
  assert.equal(v.y + 350 * v.k, 400);
  assert.equal(flyView(c, 'zzz'), null);
});

test('a question box and its card land left of the outcome pane, never under it', () => {
  const c = { pos: new Map([['a', { x: 0, y: 0 }], ['__q', { x: 490, y: 0 }]]), size: new Map([['a', { w: 420, h: 200 }], ['__q', { w: 460, h: 600 }]]), W: 1440, H: 816, st: { view: { k: 1, x: 0, y: 0 } }, overlayNode: 'a' };
  const v = flyView({ ...c, Wv: 1040 }, 'a');
  assert.ok(v.x >= 0, `the card starts in the canvas (${v.x})`);
  assert.ok(v.x + 950 * v.k <= 1040, `the box ends left of the pane (${v.x + 950 * v.k})`);
  assert.equal(v.k, 1, 'at its real size when the room holds it');
  // The pane covers the canvas from its left edge; no pane, or one off to the side, leaves the whole width.
  const box = { clientWidth: 1440, getBoundingClientRect: () => ({ left: 0 }), ownerDocument: { querySelector: () => ({ getBoundingClientRect: () => ({ left: 1040 }) }) } };
  assert.equal(seenW(box), 1040);
  assert.equal(seenW({ ...box, ownerDocument: { querySelector: () => null } }), 1440);
  // A pane that leaves under 160 px (a narrow window: it takes the full width) hides the graph: the graph is arranged for the whole canvas.
  assert.equal(seenW({ ...box, clientWidth: 420, ownerDocument: { querySelector: () => ({ getBoundingClientRect: () => ({ left: 0 }) }) } }), 420);
});

test('zoom keeps the point under the pointer still; a resize keeps the view centred', () => {
  const v = { x: 40, y: 20, k: 1 }, z = zoomView(v, 300, 200, -50);
  assert.ok(z.k > 1 && z.k <= 1.6);
  assert.ok(Math.abs((300 - z.x) / z.k - (300 - v.x) / v.k) < 1e-9);
  assert.deepEqual(resizeView(v, 1000, 800, 1200, 700), { x: 140, y: -30, k: 1 });
  assert.deepEqual(boundsOf([]), { x0: 0, y0: 0, x1: 1, y1: 1 });
  assert.equal(boundsOf([[0, 40, 10, 50]]).y0, 0, 'the top of the graph is the top of the world');
  assert.equal(boundsOf([[0, -120, 10, 50]]).y0, -120, 'a card moved above the top row grows the world upward');
});

test('a resize re-applies the camera without a rebuild', () => {
  const box = { clientWidth: 1000, clientHeight: 800, style: {}, classList: { toggle() {} } };
  const cam = { box, W: 1000, H: 800, st: { view: { x: 10, y: 20, k: 1 } }, world: { style: {} }, vw: { style: {} }, zoom: { textContent: '' }, pinH: [], ms: 0.1, bb: { x0: 0, y0: 0, x1: 100, y1: 100 } };
  graphState.cam = cam;
  apply(cam);
  const root = { querySelector: () => box };
  assert.equal(onResize(root), false, 'the same size changes nothing');
  box.clientWidth = 1200; box.clientHeight = 700;
  assert.equal(onResize(root), true);
  assert.deepEqual(cam.st.view, { x: 110, y: -30, k: 1 });
  assert.equal(cam.world.style.transform, 'translate(110px,-30px) scale(1)');
  assert.equal(cam.W, 1200);
  graphState.cam = null;
});

test('a first view nothing has moved is placed again on a resize, so no card slides under the tools; a moved one stays centred', () => {
  const box = { clientWidth: 1440, clientHeight: 816, style: {}, classList: { toggle() {} } }, bb = { x0: 0, y0: 0, x1: 1525, y1: 495 };
  const place = (W, H) => firstView(bb, W, H, false, { cx: 1210, cy: 141 }, 118).view, first = place(1440, 816);
  const st = { view: first, first }, cam = { box, place, W: 1440, H: 816, st, world: { style: {} }, vw: { style: {} }, zoom: { textContent: '' }, pinH: [], ms: 0.1, bb };
  graphState.cam = cam; const root = { querySelector: () => box };
  try {
    assert.equal(st.view.y, 118, 'it opens under the tools');
    box.clientHeight = 696; assert.equal(onResize(root), true); // the What's new card docks under the canvas
    assert.equal(st.view.y, 118, 'and stays under them');
    box.clientHeight = 816; onResize(root); assert.equal(st.view.y, 118);
    st.view = { ...st.view, y: 200 }; box.clientHeight = 716; onResize(root);
    assert.equal(st.view.y, 150, 'a view the person moved keeps its middle');
  } finally { graphState.cam = null; }
});

test('a card flown to rests where a fly at the canvas size now puts it, whether the resize came before or after the fly', () => {
  const pos = new Map([['n', { x: 100, y: 100 }]]), size = new Map([['n', { w: 200, h: 80 }]]);
  const mk = H => { const box = { clientWidth: 1000, clientHeight: H, style: {}, classList: { toggle() {}, add() {}, remove() {} }, closest: () => null }; return { box, pos, size, W: 1000, H, st: { view: { x: 0, y: 0, k: 1 } }, world: { style: {} }, vw: { style: {} }, zoom: { textContent: '' }, pinH: [], ms: 0.1, bb: { x0: 0, y0: 0, x1: 400, y1: 400 } }; };
  const aim = c => flyView({ ...c, Wv: c.W, Ht: 70 }, 'n', 1);
  const cam = mk(816); graphState.cam = cam; globalThis.matchMedia = () => ({ matches: true });
  try {
    assert.ok(aimAt(aim));
    const tall = cam.st.view.y;
    cam.H = 696; cam.box.clientHeight = 696; // the canvas shrank after the fly
    assert.equal(reaim(cam), true);
    const after = cam.st.view.y;
    const other = mk(696); graphState.cam = other; aimAt(aim); // the same fly made at the small size
    assert.equal(after, other.st.view.y, 'the same place either way');
    assert.notEqual(after, tall);
    other.st.view = { ...other.st.view, y: 5 }; other.H = 600;
    assert.equal(reaim(other), false, 'a view the person moved is left alone');
  } finally { graphState.cam = null; delete globalThis.matchMedia; }
});

// A canvas with only what input.js uses.
function canvas() {
  const L = {}, box = { _g: null, classList: { add() {}, remove() {}, toggle() {} }, addEventListener: (t, f) => (L[t] ??= []).push(f), getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, L };
  const fire = (t, e) => (L[t] ?? []).forEach(f => f({ button: 0, clientX: 0, clientY: 0, ...e }));
  return { box, fire };
}
const hit = el => ({ closest: s => (s === '.gn' ? el : null) });

function wired() {
  const { box, fire } = canvas(), picks = [], opens = [];
  box._g = { cam: { st: { view: { x: 0, y: 0, k: 1 } } }, byId: new Map([['a', { id: 'a' }]]), cb: { onPick: n => picks.push(n?.id), onOpen: n => opens.push(n?.id) }, light() {}, picked: () => null };
  return { box, fire, picks, opens };
}

test('the canvas listeners are attached once, not on every draw', () => {
  const { box } = canvas();
  attachInput(box); const n = Object.values(box.L).flat().length;
  attachInput(box); attachInput(box);
  assert.equal(Object.values(box.L).flat().length, n);
});

test('a pick then the native dblclick opens once; the picked card is not replaced', () => {
  const { box, fire, picks, opens } = wired(); attachInput(box);
  graphState.lastClick = { id: null, t: 0, el: null };
  const el = { dataset: { id: 'a' }, isConnected: true }, target = hit(el);
  fire('pointerdown', { target }); fire('pointerup', { target });
  fire('pointerdown', { target }); fire('pointerup', { target });
  fire('dblclick', { target });
  assert.deepEqual(picks, ['a']);
  assert.deepEqual(opens, ['a']);
});

test('when a pick replaces the card between the clicks, the timed check still opens it, once', () => {
  const { box, fire, picks, opens } = wired(); attachInput(box);
  graphState.lastClick = { id: null, t: 0, el: null };
  const first = { dataset: { id: 'a' }, isConnected: true };
  fire('pointerdown', { target: hit(first) }); fire('pointerup', { target: hit(first) });
  first.isConnected = false; // the redraw replaced it
  const second = { dataset: { id: 'a' }, isConnected: true };
  fire('pointerdown', { target: hit(second) }); fire('pointerup', { target: hit(second) });
  fire('dblclick', { target: hit(second) }); // a browser that does send it must not open twice
  assert.deepEqual(picks, ['a']);
  assert.deepEqual(opens, ['a']);
});

