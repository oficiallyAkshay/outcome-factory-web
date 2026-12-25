// Move cards is a mode: only in it does a drag on a card move it or reorder it in its column; outside it a drag pans.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachInput, openRoom, shutRoom } from '../web/graph/input.js';
import { arrangeHtml } from '../web/views/graph-chrome.js';
import { boundsOf, fitView, edgePan, EDGE } from '../web/graph/camera.js';
import { separate } from '../web/graph/layout.js';
import { readLayout, writeLayout } from '../web/core/persist.js';
import { readFileSync } from 'node:fs';

// A canvas with only what input.js uses, and a workstream column of three outcome cards (A over B over C).
function graph(on, frames = []) {
  const L = {}, moved = [], orders = [], intos = [];
  const cls = () => ({ add() {}, remove() {}, toggle() {} });
  const box = { classList: cls(), dataset: {}, addEventListener: (t, f) => (L[t] ??= []).push(f), removeEventListener: (t, f) => { L[t] = L[t].filter(x => x !== f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, querySelectorAll: () => [], querySelector: () => null };
  const fire = (t, e) => { let stop = false; const ev = { button: 0, clientX: 0, clientY: 0, pointerId: 1, preventDefault() {}, stopPropagation: () => { stop = true; }, ...e }; for (const f of [...(L[t] ?? [])]) { if (stop) break; f(ev); } };
  const els = new Map(), card = id => els.get(id) ?? els.set(id, { dataset: { id }, style: {}, classList: cls(), closest: s => (s === '.gcanvas' ? box : s.startsWith('.gn') ? card(id) : null) }).get(id);
  const pos = new Map([['A', { x: 0, y: 0 }], ['B', { x: 0, y: 100 }], ['C', { x: 0, y: 200 }]]);
  const size = new Map(['A', 'B', 'C'].map(id => [id, { w: 300, h: 74 }]));
  const byId = new Map(['A', 'B', 'C'].map(id => [id, { id, key: `OSS-${id}`, kind: 'outcome' }]));
  ['A', 'B', 'C'].forEach(card);
  const cam = { st: { view: { x: 0, y: 0, k: 1 } }, box: { style: {}, classList: cls() }, world: { style: { setProperty() {} } }, vw: { style: {} }, pinH: [], bb: { x0: 0, y0: 0 }, W: 1000, H: 800 };
  box._g = { cam, pos, size, byId, els, svg: { append() {} }, arr: { on }, frames, cb: { onArrange: (id, xy, z, into) => { moved.push([id, xy]); intos.push(into); }, onReorder: m => orders.push(m), onPick() {} }, rewire() {}, light() {}, picked: () => null };
  const doc = globalThis.document;
  globalThis.document = { elementsFromPoint: () => [] };
  attachInput(box);
  const press = (id, x = 0, y = 0) => fire('pointerdown', { target: card(id), clientX: x, clientY: y }), to = (x, y) => fire('pointermove', { clientX: x, clientY: y }), up = id => fire('pointerup', { target: card(id) });
  const drag = (id, dx, dy) => { const target = card(id); fire('pointerdown', { target }); fire('pointermove', { clientX: dx / 2, clientY: dy / 2 }); fire('pointermove', { clientX: dx, clientY: dy }); fire('pointerup', { target }); };
  // Each step of a drag: no two cards overlap where they are drawn (left/top of the dragged card, pos plus the make-room shift of the rest).
  const drawn = k => ({ x: pos.get(k).x, y: pos.get(k).y + parseFloat(String(card(k).style.translate ?? '').split(' ')[1] || 0) });
  const steps = (id, pts) => { const target = card(id), seen = []; fire('pointerdown', { target }); for (const [x, y] of pts) { fire('pointermove', { clientX: x, clientY: y }); const e = card(id), me = { x: parseFloat(e.style.left), y: parseFloat(e.style.top) }; seen.push(['A', 'B', 'C'].filter(k => k !== id && overlap(me, drawn(k)))); } fire('pointerup', { target }); return seen; };
  return { drag, steps, press, to, up, size, moved, intos, orders, pos, cam, done: () => { globalThis.document = doc; } };
}

test('outside move mode a drag on an outcome card neither moves nor reorders it: it pans', () => {
  const g = graph(false);
  try { g.drag('A', 0, 160); g.drag('B', 400, 10); } finally { g.done(); }
  assert.deepEqual(g.orders, [], 'no reorder');
  assert.deepEqual(g.moved, [], 'no move');
  assert.deepEqual(g.pos.get('A'), { x: 0, y: 0 }, 'the card stays where it is');
  assert.equal(g.cam.st.view.x, 400, 'the drag panned the canvas');
});

test('in move mode a drag along its column reorders the card, and a drag out of it moves the card freely', () => {
  const g = graph(true);
  try {
    g.drag('A', 10, 160); // down past B, still in its column
    g.drag('C', 480, 0); // far to the side: a free move
  } finally { g.done(); }
  assert.deepEqual(g.orders, [{ moved: 'OSS-A', col: ['OSS-B', 'OSS-A', 'OSS-C'] }], 'the column drop sets the order');
  assert.deepEqual(g.moved, [['C', [480, 200]]], 'only the side drag is a free move, told once on the drop');
  assert.equal(g.cam.st.view.x, 0, 'nothing panned');
});

const overlap = (p, q, w = 300, h = 74) => p.x < q.x + w && q.x < p.x + w && p.y < q.y + h && q.y < p.y + h;

test('a short drag that keeps the column order stays where it is dropped, and covers no card at any step', () => {
  const g = graph(true);
  let seen;
  try { seen = g.steps('C', [[5, 40], [10, 80], [10, 120]]); } finally { g.done(); }
  assert.deepEqual(g.orders, [], 'the order did not change, so nothing is reordered');
  assert.deepEqual(g.moved, [['C', [8, 320]]], 'the card is kept where it was dropped, not sent back to its old place');
  assert.deepEqual(g.pos.get('C'), { x: 8, y: 320 });
  assert.deepEqual(seen, [[], [], []], 'no card covers another at any step');
});

test('a reorder sits the card in the gap the others leave, so no two cards in the column overlap at any step', () => {
  const g = graph(true);
  let seen;
  try { seen = g.steps('A', [[5, 60], [5, 110], [5, 160], [5, 230]]); } finally { g.done(); }
  assert.deepEqual(g.orders, [{ moved: 'OSS-A', col: ['OSS-B', 'OSS-C', 'OSS-A'] }], 'the drop sets the new order');
  assert.deepEqual(seen, [[], [], [], []], 'no card covers another at any step');
});

test('a hovered card whose lines open moves the cards below it in its column down by the lines, and back when the pointer leaves', () => {
  const rect = (top, h) => ({ top, bottom: top + h, height: h }), els = new Map(), rewired = [];
  const el = (id, rows) => ({ dataset: { id }, style: {}, getBoundingClientRect: () => rect(0, 74), querySelectorAll: () => rows.map(h => ({ getBoundingClientRect: () => rect(74, h) })) });
  els.set('A', el('A', [120])); els.set('B', el('B', [])); els.set('C', el('C', [])); els.set('D', el('D', []));
  const pos = new Map([['A', { x: 0, y: 0 }], ['B', { x: 0, y: 100 }], ['C', { x: 0, y: 200 }], ['D', { x: 400, y: 100 }]]);
  const size = new Map([...pos.keys()].map(k => [k, { w: 300, h: 74 }]));
  const c = { pos, size, els, arr: { on: false }, cam: { st: { view: { k: 1 } } }, rewire: id => rewired.push(id) }, box = { _g: c };
  openRoom(box, c, els.get('A'));
  assert.deepEqual([pos.get('B').y, pos.get('C').y, pos.get('D').y], [220, 320, 100], 'its column moves down by the 120px list; the next column stays');
  assert.equal(els.get('B').style.top, '220px');
  assert.ok(pos.get('A').y + 74 + 120 <= pos.get('B').y, 'the open list ends above the next card');
  assert.deepEqual(rewired, ['B', 'C'], 'their wires follow');
  shutRoom(box);
  assert.deepEqual([pos.get('B').y, pos.get('C').y], [100, 200], 'back when the pointer leaves');
  c.arr.on = true; openRoom(box, c, els.get('A'));
  assert.equal(pos.get('B').y, 100, 'in Move cards a card keeps its closed size, so nothing moves');
});

test('a pan never selects card text: the canvas is unselectable in the macOS web view too', () => {
  assert.match(readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8'), /\.gcanvas \{[^}]*-webkit-user-select:none; user-select:none \}/);
});

test('a drag that ends on its own place keeps nothing', () => {
  const g = graph(true);
  try { g.steps('C', [[3, 40], [2, 2]]); } finally { g.done(); }
  assert.deepEqual([g.moved, g.orders], [[], []]);
  assert.deepEqual(g.pos.get('C'), { x: 0, y: 200 });
});

test('in move mode a card keeps its closed size (its lines never open) and nothing dims around the dragged card', () => {
  const css = f => readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');
  assert.match(css('card.css'), /\.arranging \.oc:not\(\.run\):not\(\.ci\):not\(\.review\) \.oc-rows:not\(\.kids\):not\(\.due\), \.arranging \.oc\.done \.oc-rows \{ display:none !important \}/);
  assert.match(css('graph.css'), /\.gcanvas\.arranging\.focus \.gn:not\(\.lit\) \{ filter:none \}/);
});

test('the bar: no Save layout or Cancel in either mode; Move cards and Reset layout keep their slots, and Reset layout is there in the mode', () => {
  const slots = h => [...h.matchAll(/<button type="button" class="tbtn ([\w-]+)/g)].map(m => m[1]);
  const shown = h => h.replace(/<[^>]+aria-hidden="true"[^>]*>[^<]*<\/button>/g, '').replace(/<[^>]+>/g, '|').split('|').filter(Boolean);
  const off = arrangeHtml({ scope: 's', on: false, has: true });
  const on = arrangeHtml({ scope: 's', on: true, has: false });
  assert.deepEqual(slots(off), ['garr-m', 'garr-r'], 'two fixed slots outside the mode');
  assert.deepEqual(slots(on), slots(off), 'the same slots, in the same order, in the mode');
  for (const h of [off, on]) {
    assert.doesNotMatch(h, /Save layout|Cancel|garr:cancel|garr:save/, 'every move is saved as it is made: no Save layout or Cancel');
    assert.doesNotMatch(h, /\btitle=/, 'no tooltip lies over the bar');
  }
  assert.deepEqual(shown(off), ['Move cards']);
  assert.deepEqual(shown(on), ['Move cards', 'Reset layout'], 'in the mode the bar shows Move cards and Reset layout');
  assert.match(off, /class="tbtn garr-m" aria-pressed="false" data-act="garr:on" data-scope="s">Move cards</);
  assert.match(off, /class="tbtn garr-r slot" data-act="garr:reset" data-scope="s" disabled tabindex="-1" aria-hidden="true"/, 'outside the mode Reset layout holds its slot, hidden and out of reach');
  assert.match(on, /class="tbtn garr-m on" aria-pressed="true" data-act="garr:off" data-scope="s">Move cards</, 'Move cards, pressed, ends the mode');
  assert.match(on, /class="tbtn garr-r" data-act="garr:reset" data-scope="s" disabled>Reset layout/, 'Reset layout is off while no card is moved');
  assert.doesNotMatch(arrangeHtml({ scope: 's', on: true, has: true }), /disabled/);
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.match(css, /\.garr \.slot \{ visibility:hidden \}/, 'a hidden slot keeps its width');
});

test('in move mode a card drags above the top row and below the bottom row, stays there, and the world grows to hold it', () => {
  const g = graph(true);
  try {
    g.drag('A', 0, -200); // straight up, past the top of its column: a free move, not a reorder
    g.drag('C', 0, 200); // straight down, past the bottom of its column
  } finally { g.done(); }
  assert.deepEqual(g.orders, [], 'no reorder');
  assert.deepEqual(g.moved, [['A', [0, -200]], ['C', [0, 400]]], 'each drop is told where the card landed');
  // Kept: the saved layout reads back the same spots, and the overlap pass of the next draw leaves them where they are.
  const m = new Map(), store = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) };
  writeLayout(store, 'ws', Object.fromEntries(g.moved));
  assert.deepEqual(readLayout(store, 'ws'), { A: [0, -200], C: [0, 400] });
  const kept = separate(g.pos, g.size);
  assert.deepEqual([kept.get('A'), kept.get('C')], [{ x: 0, y: -200 }, { x: 0, y: 400 }]);
  const bb = boundsOf([...kept].map(([id, p]) => [p.x, p.y, p.x + 300, p.y + 74]));
  assert.deepEqual(bb, { x0: 0, y0: -200, x1: 300, y1: 474 }, 'the bounds hold both moved cards');
  const v = fitView(bb, 1000, 800);
  assert.ok(v.y + bb.y0 * v.k >= 0 && v.y + bb.y1 * v.k <= 800, 'Fit shows the card above and the card below');
});

test('a card dragged near an edge of the canvas pans the view, and keeps going past one screen', () => {
  assert.deepEqual(edgePan(500, 400, 1000, 800), [0, 0], 'no pan away from the edges');
  const [, down] = edgePan(500, 2, 1000, 800), [right] = edgePan(999, 400, 1000, 800);
  assert.ok(down > 0 && right < 0, 'at the top edge the view moves down, at the right edge it moves left');
  assert.ok(edgePan(500, 2, 1000, 800)[1] > edgePan(500, EDGE - 4, 1000, 800)[1], 'faster nearer the edge');
  const frames = [], raf = globalThis.requestAnimationFrame, caf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = f => frames.push(f); globalThis.cancelAnimationFrame = () => {};
  const g = graph(true);
  try {
    g.press('A', 500, 30); g.to(500, 2); // hold the top card at the top edge of the canvas
    for (let i = 0; i < 60 && frames.length; i++) frames.shift()();
    g.up('A');
  } finally { g.done(); globalThis.requestAnimationFrame = raf; globalThis.cancelAnimationFrame = caf; }
  assert.ok(g.cam.st.view.y > 800, `the view panned more than one screen (${g.cam.st.view.y}px)`);
  const [[id, [, y]]] = g.moved;
  assert.equal(id, 'A');
  assert.ok(y < -800, `the card went with it, above the top row (${y})`);
});

test('a hovered card whose lines open in its own flow (the graph) makes the same room below it, measured from its open height', () => {
  const rect = (top, h) => ({ top, bottom: top + h, height: h }), els = new Map();
  const el = (id, h) => ({ dataset: { id }, style: {}, getBoundingClientRect: () => rect(0, h), querySelectorAll: () => [] });
  els.set('A', el('A', 74 + 120)); els.set('B', el('B', 74));
  const pos = new Map([['A', { x: 0, y: 0 }], ['B', { x: 0, y: 100 }]]);
  const c = { pos, size: new Map([...pos.keys()].map(k => [k, { w: 300, h: 74 }])), els, arr: { on: false }, cam: { st: { view: { k: 0.5 } } }, rewire() {} }, box = { _g: c };
  els.get('A').getBoundingClientRect = () => rect(0, (74 + 120) * 0.5); // on screen at 50%
  openRoom(box, c, els.get('A'));
  assert.equal(pos.get('B').y, 220, 'the card below moves down by the open lines, in canvas pixels');
  shutRoom(box);
  assert.equal(pos.get('B').y, 100);
});

test('a card dragged into a frame its cards fill is set below them and still goes into that frame', () => {
  const g = graph(true, [{ id: 'F', x: -16, y: 184, w: 332, h: 106, members: ['C'] }]); // fitted tight around C
  try { g.drag('A', 10, 210); g.drag('B', 700, 0); } finally { g.done(); }
  assert.equal(g.moved[0][1][1] + 74 / 2 > 184 + 106, true, 'the card is set clear of C, its middle below the frame');
  assert.deepEqual(g.intos, ['F', null], 'the drop names the frame it was dragged into; a drop outside every frame names none');
});
