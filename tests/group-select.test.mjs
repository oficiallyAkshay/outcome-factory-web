// Several cards at any time: Cmd+drag selects the cards the box touches, a drag on a selected card
// moves them all with their lines, Esc or a click on empty canvas clears the selection, and panning, line drawing and reorder still work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachInput, clearSelection } from '../web/graph/input.js';
import { graphState } from '../web/graph/camera.js';
import { makeEnv } from './fe-env.mjs';
import { S } from '../web/core/store.js';
import { savedLayout } from '../web/core/model.js';
import { arrangeGroup, undoGraph } from '../web/ctl/graph.js';

// A canvas with only what input.js uses: a column of three outcome cards (A over B over C) and D to the side.
function graph({ on = false } = {}) {
  const L = {}, groups = [], orders = [], links = [], picks = [], rewired = [];
  const cls = () => { const s = new Set(); return { add: (...k) => k.forEach(x => s.add(x)), remove: (...k) => k.forEach(x => s.delete(x)), toggle: (k, v) => (v ?? !s.has(k) ? s.add(k) : s.delete(k)), contains: k => s.has(k) }; };
  const box = { style: {}, classList: cls(), dataset: {}, addEventListener: (t, f, cap) => (L[t] ??= []).push([f, !!cap]), removeEventListener: (t, f) => { L[t] = L[t].filter(([x]) => x !== f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, querySelectorAll: () => [], querySelector: () => null };
  const world = { style: { setProperty() {} }, append() {} };
  // Capture listeners run first; stopPropagation stops the rest, preventDefault is seen by the later ones (as in the browser).
  const fire = (t, e) => {
    let stop = false, dp = false;
    const ev = { button: 0, clientX: 0, clientY: 0, pointerId: 1, target: world, metaKey: false, ctrlKey: false, shiftKey: false, preventDefault: () => { dp = true; }, stopPropagation: () => { stop = true; }, get defaultPrevented() { return dp; }, ...e };
    const ls = [...(L[t] ?? [])].sort((a, b) => b[1] - a[1]);
    for (const [f] of ls) { if (stop) break; f(ev); }
  };
  world.closest = () => null;
  const els = new Map(), ports = new Map();
  const card = id => els.get(id) ?? els.set(id, { dataset: { id }, style: {}, classList: cls(), closest: s => (s === '.gcanvas' ? box : s === '.gn' || s === '.gn:not(.src)' ? card(id) : null), querySelector: () => null }).get(id);
  const port = (id, side) => ports.get(id + side) ?? ports.set(id + side, { classList: { contains: k => k === side }, closest: s => (s === '.gn' ? card(id) : s.includes('.port') ? port(id, side) : null) }).get(id + side);
  const pos = new Map([['A', { x: 0, y: 0 }], ['B', { x: 0, y: 100 }], ['C', { x: 0, y: 200 }], ['D', { x: 500, y: 0 }]]);
  const size = new Map([...pos.keys()].map(id => [id, { w: 300, h: 74 }]));
  const byId = new Map([...pos.keys()].map(id => [id, { id, key: `OSS-${id}`, kind: 'outcome' }]));
  [...pos.keys()].forEach(card);
  const cam = { st: { view: { x: 0, y: 0, k: 1 } }, box, world, vw: { style: {} }, pinH: [], bb: { x0: 0, y0: 0 }, W: 1000, H: 800 };
  box._g = { cam, pos, size, byId, els, world, svg: { append() {} }, arr: { on }, cb: { onArrange() {}, onReorder: m => orders.push(m), onPick: n => picks.push(n?.id ?? null), onLink: l => links.push([l.blocker.id, l.blocked.id]), onGroup: (m, z) => groups.push([m, z]) }, rewire: id => rewired.push(id), light() {}, picked: () => null, portAt: id => [pos.get(id).x, pos.get(id).y] };
  graphState.cam = cam;
  const doc = globalThis.document;
  let under = [];
  globalThis.document = { elementsFromPoint: () => under, createElement: () => ({ style: {}, remove() {} }), createElementNS: () => ({ setAttribute() {}, remove() {} }) };
  attachInput(box);
  const at = (x, y) => ({ clientX: x, clientY: y });
  const api = {
    box, pos, cam, groups, orders, links, picks, rewired, card, port,
    sel: () => [...(box._sel ?? [])].sort(), marked: () => [...els].filter(([, e]) => e.classList.contains('msel')).map(([k]) => k).sort(),
    // A drag from (x0, y0) to (x1, y1) with its target and keys, in two steps.
    drag(t, [x0, y0], [x1, y1], keys = {}) { const target = t ?? world; fire('pointerdown', { target, ...at(x0, y0), ...keys }); fire('pointermove', { target, ...at((x0 + x1) / 2, (y0 + y1) / 2), ...keys }); fire('pointermove', { target, ...at(x1, y1), ...keys }); fire('pointerup', { target, ...at(x1, y1), ...keys }); },
    click(t, keys = {}) { const target = t ?? world; fire('pointerdown', { target, ...keys }); fire('pointerup', { target, ...keys }); },
    over: els => { under = els; },
    done: () => { globalThis.document = doc; },
  };
  return api;
}

test('Cmd+drag on empty canvas draws a box that selects the cards it touches and shows them as selected; it does not pan', () => {
  const g = graph();
  try { g.drag(undefined, [-20, -20], [40, 120], { metaKey: true }); } finally { g.done(); }
  assert.deepEqual(g.sel(), ['A', 'B'], 'the box touches A and B, not C below it or D to the side');
  assert.deepEqual(g.marked(), ['A', 'B'], 'the selected cards carry the selected look');
  assert.deepEqual(g.cam.st.view, { x: 0, y: 0, k: 1 }, 'no pan');
});

test('Ctrl+drag also draws the box (off a Mac), and Cmd+Shift+drag adds to the selection', () => {
  const g = graph();
  try {
    g.drag(undefined, [-20, -20], [40, 20], { ctrlKey: true });
    g.drag(undefined, [480, -20], [520, 20], { metaKey: true, shiftKey: true });
  } finally { g.done(); }
  assert.deepEqual(g.sel(), ['A', 'D']);
});

test('a drag on any selected card moves all of them together and their lines follow, outside Edit layout; the drop is kept once', () => {
  const g = graph();
  try {
    g.drag(undefined, [-20, -20], [40, 120], { metaKey: true }); // A and B
    g.drag(g.card('B'), [10, 110], [210, 150]);
  } finally { g.done(); }
  assert.deepEqual([g.pos.get('A'), g.pos.get('B'), g.pos.get('C')], [{ x: 200, y: 40 }, { x: 200, y: 140 }, { x: 0, y: 200 }], 'A and B moved by the same step; C stayed');
  assert.equal(g.card('A').style.left, '200px');
  assert.ok(g.rewired.includes('A') && g.rewired.includes('B'), 'their lines are drawn again as they move');
  assert.deepEqual(g.groups.map(([m]) => m), [{ A: [200, 40], B: [200, 140] }], 'one drop, both spots');
  assert.deepEqual(g.groups[0][1], { A: { w: 300, h: 74 }, B: { w: 300, h: 74 } }, 'with their measured sizes');
  assert.deepEqual(g.cam.st.view, { x: 0, y: 0, k: 1 }, 'the canvas did not pan');
  assert.deepEqual(g.orders, [], 'a group never reorders');
});

test('a group dragged from a hovered card whose lines pushed the card below keeps its shape: the lines shut first', () => {
  const g = graph();
  try {
    g.click(g.card('B'), { shiftKey: true }); g.click(g.card('C'), { shiftKey: true });
    g.pos.set('C', { x: 0, y: 320 }); g.box._room = { c: g.box._g, id: 'B', dy: 120, moved: [['C', { x: 0, y: 200 }]] }; // B is hovered, its open lines push C down
    g.drag(g.card('B'), [10, 110], [10, 510]);
  } finally { g.done(); }
  assert.deepEqual(g.groups.map(([m]) => m), [{ B: [0, 500], C: [0, 600] }], 'C keeps its place under B');
});

test('in Edit layout a group of cards dragged down its column moves together and never reorders', () => {
  const g = graph({ on: true });
  try {
    g.drag(undefined, [-20, -20], [40, 120], { metaKey: true });
    g.drag(g.card('A'), [10, 10], [10, 170]);
  } finally { g.done(); }
  assert.deepEqual(g.orders, [], 'no reorder');
  assert.deepEqual(g.groups.map(([m]) => m), [{ A: [0, 160], B: [0, 260] }]);
});

test('Shift+click adds or removes one card, and opens nothing', () => {
  const g = graph();
  try { g.click(g.card('A'), { shiftKey: true }); g.click(g.card('C'), { shiftKey: true }); g.click(g.card('A'), { shiftKey: true }); } finally { g.done(); }
  assert.deepEqual(g.sel(), ['C']);
  assert.deepEqual(g.picks, [], 'no card was picked');
});

test('Esc or a click on empty canvas clears the selection', () => {
  const g = graph();
  try {
    g.drag(undefined, [-20, -20], [40, 120], { metaKey: true });
    assert.equal(clearSelection(), true, 'Esc clears it');
    assert.deepEqual([g.sel(), g.marked()], [[], []]);
    assert.equal(clearSelection(), false, 'a second Esc goes on to the next thing');
    g.drag(undefined, [-20, -20], [40, 120], { metaKey: true });
    g.click(undefined);
  } finally { g.done(); }
  assert.deepEqual([g.sel(), g.marked()], [[], []], 'a click on empty canvas clears it');
});

test('with cards selected, a plain drag on empty canvas or on a card not selected still pans', () => {
  const g = graph();
  try {
    g.drag(undefined, [-20, -20], [40, 20], { metaKey: true }); // A
    g.drag(undefined, [700, 400], [760, 430]);
    g.drag(g.card('C'), [10, 210], [110, 210]);
  } finally { g.done(); }
  assert.deepEqual(g.cam.st.view, { x: 160, y: 30, k: 1 });
  assert.deepEqual(g.groups, [], 'nothing moved');
  assert.deepEqual(g.sel(), ['A'], 'and the selection stays');
});

test('with cards selected, a drag from a selected card\'s notch still draws a line', () => {
  const g = graph();
  try {
    g.drag(undefined, [-20, -20], [40, 120], { metaKey: true });
    g.over([g.card('D')]);
    g.drag(g.port('A', 'out'), [300, 20], [500, 20]);
  } finally { g.done(); }
  assert.deepEqual(g.links, [['A', 'D']], 'D waits on A');
  assert.deepEqual(g.groups, [], 'no card moved');
});

test('in Edit layout, with one other card selected, a drag along the column still reorders', () => {
  const g = graph({ on: true });
  try {
    g.click(g.card('C'), { shiftKey: true });
    g.drag(g.card('A'), [0, 0], [10, 160]);
  } finally { g.done(); }
  assert.deepEqual(g.orders, [{ moved: 'OSS-A', col: ['OSS-B', 'OSS-A', 'OSS-C'] }]);
  assert.deepEqual(g.groups, []);
});

test('a group drop is kept at once outside Edit layout, as one change that one Cmd+Z takes back', () => {
  makeEnv({});
  const m = new Map(), was = globalThis.localStorage;
  globalThis.localStorage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } };
  try {
  S.r = { view: 'graph', id: null, ws: null, tab: null, ticket: null };
  S.garr = { scope: null, on: false, undo: [] };
  const scope = 'test:group';
  arrangeGroup(scope, { 'o:A': [200, 40], 'o:B': [200, 140] }, { 'o:A': { w: 300, h: 74 } });
  assert.deepEqual(savedLayout(scope).saved, { 'o:A': [200, 40], 'o:B': [200, 140] });
  assert.equal(undoGraph(), true);
  assert.deepEqual(savedLayout(scope).saved, {}, 'both cards go back');
  } finally { globalThis.localStorage = was; }
});

test('Cmd+drag inside a hovered card with its lines open selects that card only: the cards its lines pushed down stay down', () => {
  const g = graph();
  try {
    g.pos.set('B', { x: 0, y: 220 }); g.pos.set('C', { x: 0, y: 320 }); // A's open lines (120px) pushed B and C down (openRoom)
    g.box._room = { c: g.box._g, id: 'A', dy: 120, moved: [['B', { x: 0, y: 100 }], ['C', { x: 0, y: 200 }]] };
    g.drag(g.card('A'), [10, 120], [180, 150], { metaKey: true }); // within A's open lines, below its card at rest
  } finally { g.done(); }
  assert.deepEqual(g.sel(), ['A'], 'the card whose lines the box is in, and not B pulled back up under the pointer');
  assert.deepEqual([g.pos.get('B'), g.card('A').classList.contains('roomopen')], [{ x: 0, y: 100 }, false], 'the room shuts once the box ends');
});
