// A line or an order change on the graph shows on the next draw, before the engine answers; a board read that lands while the
// write is on its way, or before the tracker shows it, does not take it back; a refused write puts the graph back and says why.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { S, onDraw, drawWaiting } from '../web/core/store.js';
import { load } from '../web/ctl/load.js';
import { linkNodes, unlinkNodes, orderNodes, undoEdit, arrangeMove } from '../web/ctl/graph.js';
import { viewModel } from '../web/core/vm.js';
import { attachInput } from '../web/graph/input.js';
import { SIGN_ROOM } from '../web/model/signs.js';
import { makeEnv, engineRoutes, T, later } from './fe-env.mjs';

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(20));

// Three outcomes of one workstream, each with one ticket. Outcome B waits on outcome A (an outcome link: the line A to B).
const board = (over = {}) => [
  T('A', null, 'ready', { job: 'outcome', lane: 'w', order: 0, ...over.A }), T('a1', 'A', 'ready'),
  T('B', null, 'ready', { job: 'outcome', lane: 'w', order: 1, blockers: ['A'], ...over.B }), T('b1', 'B', 'ready', over.b1),
  T('C', null, 'ready', { job: 'outcome', lane: 'w', order: 2, ...over.C }), T('c1', 'C', 'ready', over.c1),
];
const lanes = { lanes: [{ id: 'w', mode: 'live', slots: 1 }] };
async function held(extra = {}, tickets = board()) {
  await wait(25);
  const env = makeEnv(engineRoutes({ tickets, extra: { 'GET lanes': lanes, ...extra } }));
  await load();
  S.r = { ...S.r, view: 'graph', ws: 'w', id: null, ticket: null };
  return env;
}
const node = key => viewModel().graph.nodes.find(n => n.key === key);
const waits = (from, to) => viewModel().graph.links.some(l => l.source === node(from).id && l.target === node(to).id);
const orderOf = key => S.outs.find(o => o.id === key).head.order;

test('a drawn line shows before the engine answers, a read on the way keeps it, and the hold ends once the engine shows it', async () => {
  const gate = later();
  const env = await held({ 'PUT tickets/C/blockers': () => gate.p });
  const done = linkNodes({ blocker: node('B'), blocked: node('C') });
  assert.equal(waits('B', 'C'), true, 'the line is drawn on the next draw, with no wait for the engine');
  await load(); // the stream asks for a read; the engine has not taken the write yet
  assert.equal(waits('B', 'C'), true, 'a read that lands while the write is on its way does not take the line off');
  gate.resolve({});
  await done;
  assert.equal(waits('B', 'C'), true, 'the tracker has not shown it yet: the line stays');
  env.routes['GET tickets?limit=500&offset=0'] = board({ C: { blockers: ['B'] } });
  await load();
  assert.equal(waits('B', 'C'), true);
  assert.deepEqual(S.gheld, {}, 'the engine shows the line: nothing is held any more');
});

test('a removed line goes before the engine answers and stays gone through a read on the way', async () => {
  const gate = later();
  await held({ 'PUT tickets/B/blockers': () => gate.p });
  const done = unlinkNodes({ from: node('A'), to: node('B') });
  assert.equal(waits('A', 'B'), false, 'the line goes on the next draw');
  await load();
  assert.equal(waits('A', 'B'), false, 'a read on the way does not draw it again');
  gate.resolve({});
  await done;
});

test('a card moved in its column takes its new place before the engine answers; the writes go out together', async () => {
  const gates = { A: later(), B: later(), C: later() };
  const env = await held(Object.fromEntries(['A', 'B', 'C'].map(k => [`PUT outcomes/${k}/place`, () => gates[k].p])));
  const done = orderNodes({ moved: 'C', col: ['C', 'A', 'B'] });
  assert.deepEqual(['C', 'A', 'B'].map(orderOf), [0, 1, 2], 'the new order shows at once');
  await wait(5);
  assert.equal(env.sent('PUT', /place$/).length, 3, 'every place is sent at once, not one after the other');
  await load();
  assert.deepEqual(['C', 'A', 'B'].map(orderOf), [0, 1, 2], 'a read on the way keeps the new order');
  for (const g of Object.values(gates)) g.resolve({});
  await done;
});

test('a refused line goes back off the graph and says why', async () => {
  await held({ 'PUT tickets/C/blockers': { status: 502, json: { error: 'the tracker did not take it' } } });
  await linkNodes({ blocker: node('B'), blocked: node('C') });
  assert.equal(waits('B', 'C'), false, 'the line is gone again');
  assert.equal(S.linkErr, 'Could not link: the tracker did not take it.');
  assert.equal(S.gundo, null, 'no Undo for a change that did not happen');
  assert.deepEqual(S.gheld, {});
});

test('a refused move puts the cards back in their order and says why', async () => {
  await held({ 'PUT outcomes/C/place': { status: 502, json: { error: 'slow tracker' } }, 'PUT outcomes/A/place': {}, 'PUT outcomes/B/place': {} });
  await orderNodes({ moved: 'C', col: ['C', 'A', 'B'] });
  assert.deepEqual(['A', 'B', 'C'].map(orderOf), [0, 1, 2], 'the old order is back');
  assert.equal(S.linkErr, 'Could not move the card: slow tracker.');
});

test('a line that is already there sends nothing and says so, so its Undo cannot take off the line that was there', async () => {
  const env = await held({ 'PUT tickets/B/blockers': {} });
  await linkNodes({ blocker: node('A'), blocked: node('B') });
  assert.equal(env.sent('PUT', /blockers$/).length, 0);
  assert.equal(S.gundo, null);
  assert.equal(S.linkErr, 'B already waits on A.');
});

test('two edits one after the other: the second is sent only once the first is answered, and Undo before the save waits too', async () => {
  const first = later(), log = [];
  const env = await held({
    'PUT tickets/C/blockers': b => { log.push(['C', b]); return first.p; },
    'PUT tickets/B/blockers': b => { log.push(['B', b]); return {}; },
  });
  const one = linkNodes({ blocker: node('B'), blocked: node('C') });
  const two = unlinkNodes({ from: node('A'), to: node('B') });
  assert.equal(waits('B', 'C'), true); assert.equal(waits('A', 'B'), false, 'both show at once');
  const three = linkNodes({ blocker: node('C'), blocked: node('B') });
  assert.equal(S.linkErr, 'Could not link: C already waits on B, so this would make a loop.', 'the loop check sees the line not yet saved');
  await wait(5);
  assert.deepEqual(log.map(x => x[0]), ['C'], 'the second write waits for the first');
  first.resolve({});
  await Promise.all([one, two, three]);
  assert.deepEqual(log.map(x => x[0]), ['C', 'B']);
  const undo = undoEdit();
  assert.equal(waits('A', 'B'), true, 'Undo shows at once too');
  await undo;
  assert.deepEqual(env.sent('PUT', /blockers$/).at(-1).body, { add: ['A'] });
});

// The drop of a reordered card: at no step do two cards of the column overlap, and the dropped card sits in its new slot.
function column({ signed = [] } = {}) {
  const L = {}, cls = () => { const s = new Set(); return { add: (...k) => k.forEach(x => s.add(x)), remove: (...k) => k.forEach(x => s.delete(x)), toggle() {}, contains: k => s.has(k) }; };
  const box = { classList: cls(), dataset: {}, addEventListener: (t, f) => (L[t] ??= []).push(f), removeEventListener: (t, f) => { L[t] = L[t].filter(x => x !== f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, querySelectorAll: () => [], querySelector: () => null };
  const fire = (t, e) => { let stop = false; const ev = { button: 0, clientX: 0, clientY: 0, pointerId: 1, preventDefault() {}, stopPropagation: () => { stop = true; }, ...e }; for (const f of [...(L[t] ?? [])]) { if (stop) break; f(ev); } };
  const ids = ['A', 'B', 'C'], h = { A: 74, B: 120, C: 74 }, post = id => (signed.includes(id) ? SIGN_ROOM : 0); // a signed card has its post above it
  const pos = new Map(); let y = 0; for (const id of ids) { y += post(id); pos.set(id, { x: 0, y }); y += h[id] + 26; }
  const size = new Map(ids.map(id => [id, { w: 300, h: h[id] }]));
  const els = new Map(), card = id => els.get(id) ?? els.set(id, { dataset: { id }, style: { top: `${pos.get(id).y}px` }, classList: cls(), closest: s => (s === '.gcanvas' ? box : s.startsWith('.gn') ? card(id) : null) }).get(id);
  ids.forEach(card);
  const orders = [];
  const cam = { st: { view: { x: 0, y: 0, k: 1 } }, box: { style: {}, classList: cls() }, world: { style: { setProperty() {} } }, vw: { style: {} }, pinH: [], bb: { x0: 0, y0: 0 }, W: 1000, H: 800 };
  box._g = { cam, pos, size, byId: new Map(ids.map(id => [id, { id, key: id, kind: 'outcome', card: { signed: signed.includes(id) } }])), els, svg: { append() {} }, arr: { on: true }, cb: { onReorder: m => orders.push(m), onArrange() {}, onPick() {} }, rewire() {}, light() {}, picked: () => null };
  const doc = globalThis.document; globalThis.document = { elementsFromPoint: () => [] };
  attachInput(box);
  // Where each card shows now: its top plus the shift it is drawn with.
  const shown = () => ids.map(id => { const e = els.get(id), t = parseFloat(e.style.top), dy = parseFloat(String(e.style.translate ?? '').split(' ')[1] ?? 0) || 0; return { id, y0: t + dy - post(id), y1: t + dy + h[id] }; }).sort((a, b) => a.y0 - b.y0);
  const overlap = () => { const s = shown(); return s.some((c, i) => i && c.y0 < s[i - 1].y1); };
  return { fire, card, shown, overlap, orders, done: () => { globalThis.document = doc; } };
}
for (const [name, id, dy, want] of [['down to the bottom', 'A', 260, ['B', 'C', 'A']], ['up to the top', 'C', -260, ['C', 'A', 'B']], ['down one', 'A', 140, ['B', 'A', 'C']]]) {
  test(`a card dropped ${name} of its column sits in its new slot at the drop, overlapping no card`, () => {
    const g = column();
    try {
      g.fire('pointerdown', { target: g.card(id) });
      g.fire('pointermove', { clientX: 1, clientY: dy / 2 });
      g.fire('pointermove', { clientX: 1, clientY: dy });
      g.fire('pointerup', { target: g.card(id) });
      assert.deepEqual(g.orders.map(o => o.col), [want]);
      assert.deepEqual(g.shown().map(c => c.id), want, 'the cards show in the new order');
      assert.equal(g.overlap(), false, 'no two cards overlap once the card is dropped');
    } finally { g.done(); }
  });
}

// A signed card has its post above it: a reorder leaves room for the post at every step, so the post never lies on the card above.
for (const [name, id, dy, want] of [['up to the top', 'C', -320, ['C', 'A', 'B']], ['down to the bottom', 'A', 260, ['B', 'C', 'A']]]) {
  test(`a signed card dragged ${name} of its column keeps its post clear of the other cards at every step`, () => {
    const g = column({ signed: [id] });
    try {
      g.fire('pointerdown', { target: g.card(id) });
      const seen = [];
      for (const k of [0.3, 0.6, 1]) { g.fire('pointermove', { clientX: 1, clientY: dy * k }); seen.push(g.overlap()); }
      g.fire('pointerup', { target: g.card(id) });
      assert.deepEqual(g.orders.map(o => o.col), [want]);
      assert.deepEqual(seen, [false, false, false], 'no card or post overlaps another during the drag');
      assert.equal(g.overlap(), false, 'nor at the drop');
    } finally { g.done(); }
  });
}

test('while a card is reordered the held zones are hidden, so no card slides over a zone left in its old place', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8'), /^\.ordering \.gsignz \{ visibility:hidden \}/m);
});

// The draw that shows an edit runs at once, not after the pointer's release lets the held draw go: the graph is drawn in the frame
// right after the release, before the next paint (draw.js draws the graph in that frame's animation callback).
for (const [name, act] of [
  ['a drawn line', () => linkNodes({ blocker: node('B'), blocked: node('C') })],
  ['a removed line', () => unlinkNodes({ from: node('A'), to: node('B') })],
  ['a reorder', () => orderNodes({ moved: 'C', col: ['C', 'A', 'B'] })],
  ['a card moved freely', () => { S.garr = { scope: 'test:free', on: true, undo: [] }; arrangeMove('o:A', [400, 40]); S.garr = { scope: null, on: false, undo: [] }; }],
]) {
  test(`${name} is drawn at once, with no draw left waiting for a later frame`, async () => {
    await held();
    let drawn = 0, graphToo = false;
    onDraw(() => { drawn++; graphToo = S.gnow; S.gnow = false; });
    try {
      const done = act();
      assert.equal(drawn, 1, 'the page drew the edit at once');
      assert.equal(graphToo, true, 'and that draw draws the graph too, not a frame later (draw.js)');
      assert.equal(drawWaiting(), null, 'no draw is left waiting');
      await done;
    } finally { onDraw(null); }
  });
}

test('the refusal shows above the Undo spot at the foot of the graph, not under the toolbar at the top, and is read out', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  const rule = css.match(/^\.glinkerr \{([^}]*)\}/m)?.[1] ?? '';
  assert.match(rule, /bottom:calc\(2 \* var\(--s3\) \+ var\(--bar-h\)\)/);
  assert.doesNotMatch(rule, /\btop:/, 'the toolbar sits at the top right and covered the message');
  assert.match(readFileSync(new URL('../web/graph/render.js', import.meta.url), 'utf8'), /className = 'gfloat glinkerr'; m\.setAttribute\('role', 'alert'\)/);
});
