// The graph is drawn through the page's own modules in the test DOM: a draw that changes nothing writes nothing, a real change
// rebuilds, an open question box survives a rebuild, Reset layout forgets the remembered places, and the page's patcher
// (setHtml) leaves what the graph put into its canvas alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { drawGraph } = await import('../web/graph/render.js'), { resetGraph } = await import('../web/graph/camera.js');
const { graphState } = await import('../web/graph/camera.js');
const { setHtml } = await import('../web/core/mount.js');
const d = dom.document, root = d.getElementById('root');

const T = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', updated: 1, ...extra });
const tickets = [T('P', null, 'running', { body: 'Done when\n- a\n- b\n' }), T('a', 'P', 'running', { line: 1 }), T('b', 'P', 'ready', { line: 2, blockers: ['a'] })];
const ctx = { asking: null, reading: new Map(), paused: false };
const dataAt = (now, ts = tickets) => graphData(outcomes(ts, { now }), { now, focus: 'P', ctx });
const page = note => `<p>${note}</p><div class="gcanvas" id="graph-canvas" data-own></div>`;
// The page puts the canvas in through setHtml (empty); the test gives it the size a browser would.
function mount(scope) {
  setHtml(root, page('first'));
  const box = d.getElementById('graph-canvas');
  Object.defineProperty(box, 'clientWidth', { value: 900, configurable: true }); Object.defineProperty(box, 'clientHeight', { value: 600, configurable: true });
  graphState.scopes.delete(scope);
  return box;
}

test('drawing the same picture at a later clock keeps every node; a real change patches the picture in place', () => {
  const box = mount('same');
  drawGraph(root, dataAt(1000), { scope: 'same' });
  const world = box.firstElementChild, card = box.querySelector('.gn[data-id="a"]');
  assert.ok(card, 'a ticket card was drawn');
  drawGraph(root, dataAt(1000 + 61000), { scope: 'same' });
  assert.equal(box.firstElementChild, world, 'a minute later, nothing is rebuilt');
  assert.equal(box.querySelector('.gn[data-id="a"]'), card);
  drawGraph(root, dataAt(1000, tickets.map(t => (t.id === 'b' ? { ...t, stage: 'done' } : t))), { scope: 'same' });
  assert.equal(box.firstElementChild, world, 'a change patches the world; a rebuild would fade every card in again');
  assert.equal(box.querySelector('.gn[data-id="a"]'), card, 'a card keeps its node');
  assert.equal(box.querySelectorAll('.gmini').length, 1);
});

test('an open question box keeps its node through a redraw and a pick; another ticket gets its own box with no second fade', () => {
  const box = mount('ask');
  const ov = (key, of = 'a', text = 'Which one?') => ({ kind: 'ask', node: 'a', of, cls: '', html: `<b>${text}</b><textarea></textarea>`, key });
  drawGraph(root, dataAt(1000), { scope: 'ask', overlay: ov('a:1') });
  const q = box.querySelector('.qnode');
  assert.ok(q, 'the question box is open on its card');
  const changed = tickets.map(t => (t.id === 'b' ? { ...t, stage: 'done' } : t));
  drawGraph(root, dataAt(1000, changed), { scope: 'ask', overlay: ov('a:1') });
  assert.equal(box.querySelector('.qnode'), q, 'the same box after a rebuild');
  const card = box.querySelector('.gn[data-id="a"]');
  drawGraph(root, dataAt(1000, tickets), { scope: 'ask', overlay: ov('a:2', 'a', 'Two picked') });
  assert.equal(box.querySelector('.qnode'), q, 'a pick changes the words, not the box');
  assert.equal(q.querySelector('b').textContent, 'Two picked');
  assert.equal(box.querySelector('.gn[data-id="a"]'), card, 'and not the card');
  assert.ok(card.classList.contains('focus'));
  drawGraph(root, dataAt(1000, tickets), { scope: 'ask', overlay: ov('b:1', 'b') });
  assert.notEqual(box.querySelector('.qnode'), q, 'another ticket is another box');
  assert.ok(box.querySelector('.qnode').classList.contains('still'));
});

test('Fit and Reset layout forget the remembered places, so the next draw lays out afresh', () => {
  mount('reset');
  drawGraph(root, dataAt(1000), { scope: 'reset' });
  assert.ok(graphState.scopes.get('reset').mem, 'every card on the page has a remembered place');
  resetGraph('reset');
  assert.equal(graphState.scopes.get('reset').mem, null);
  drawGraph(root, dataAt(1000, tickets.map(t => (t.id === 'b' ? { ...t, stage: 'done' } : t))), { scope: 'reset' }); // a changed picture, as after the dependency switch
  assert.ok(graphState.scopes.get('reset').mem, 'the next draw remembers the new places');
  assert.ok(graphState.scopes.get('reset').view, 'and frames the picture again');
});

// The page patches #main in place (core/morph.js). The canvas is filled by drawGraph, and the page's own markup holds it empty:
// a change beside it must not empty it or reset the classes drawGraph put on it.
test('a page change beside the canvas leaves the drawn graph in it', () => {
  const box = mount('morph');
  drawGraph(root, dataAt(1000), { scope: 'morph' });
  const world = box.firstElementChild;
  setHtml(root, page('second'));
  assert.equal(d.getElementById('graph-canvas'), box);
  assert.equal(box.firstElementChild, world, 'the world is still in the canvas');
  drawGraph(root, dataAt(1000 + 61000), { scope: 'morph' });
  assert.equal(box.firstElementChild, world, 'and the next draw does not rebuild it');
});

test('no two cards ever overlap: a stacked saved place moves down, and a drag onto a card stops beside it', async () => {
  const { separate, freeSpot, CARD_GAP } = await import('../web/graph/layout.js');
  const size = new Map([['a', { w: 420, h: 800 }], ['b', { w: 420, h: 600 }], ['c', { w: 420, h: 80 }]]);
  const clash = pos => [...pos].some(([i, p]) => [...pos].some(([j, q]) => i < j && p.x < q.x + size.get(j).w && q.x < p.x + size.get(i).w && p.y < q.y + size.get(j).h + CARD_GAP && q.y < p.y + size.get(i).h + CARD_GAP));
  const out = separate(new Map([['a', { x: 0, y: 0 }], ['b', { x: 8, y: 90 }], ['c', { x: 0, y: 300 }]]), size);
  assert.ok(!clash(out));
  assert.deepEqual(out.get('a'), { x: 0, y: 0 }, 'the top card keeps its place');
  const spot = freeSpot('c', { x: 0, y: 700 }, out, size);
  assert.ok(!clash(new Map(out).set('c', spot)), 'a dragged card cannot land on another');
  assert.deepEqual(freeSpot('c', { x: 2000, y: 0 }, out, size), { x: 2000, y: 0 }, 'free ground is taken as asked');
});

// A line between two outcome cards lights red under the pointer, as the click that removes it. The board's updates draw the lines
// again; the red stays on under a still pointer, and on the line's end, where a card notch's touch ring lies over it.
test('the line under a still pointer stays lit through every board update, and up to the card notch', () => {
  const box = mount('wire');
  const at = (b = 'ready') => ({ nodes: [{ id: 'o:A', key: 'A', kind: 'outcome', stage: 'running', title: 'A' }, { id: 'o:B', key: 'B', kind: 'outcome', stage: b, title: 'B' }], links: [{ source: 'o:A', target: 'o:B', kind: 'blocks' }] });
  let under = () => [];
  d.elementsFromPoint = () => under();
  const opts = { scope: 'wire', onUnlink() {} };
  drawGraph(root, at(), opts);
  const line = () => box.querySelector('path.whit');
  under = () => [line(), box.querySelector('.gwires')];
  box.dispatchEvent(new dom.window.MouseEvent('pointermove', { clientX: 300, clientY: 13 }));
  const first = line();
  assert.ok(first.classList.contains('hot'), 'the line under the pointer is lit');
  for (let i = 0; i < 10; i++) { // ten board updates while the pointer rests on the line
    drawGraph(root, at(i % 2 ? 'ready' : 'running'), opts);
    assert.ok(line().classList.contains('hot'), `still lit after update ${i + 1}`);
  }
  assert.notEqual(line(), first, 'the updates drew the line again');
  // Near card B the notch's touch ring is on top; the line under it stays lit. The notch dot itself is the handle for a new line.
  const port = box.querySelector('.gn[data-id="o:B"] .port.in');
  port.getBoundingClientRect = () => ({ left: 590, right: 598, top: 9, bottom: 17 });
  under = () => [port, port.closest('.gn'), line(), box.querySelector('.gwires')];
  box.dispatchEvent(new dom.window.MouseEvent('pointermove', { clientX: 584, clientY: 13 }));
  assert.ok(line().classList.contains('hot'), 'lit on the end of the line, under the notch ring');
  box.dispatchEvent(new dom.window.MouseEvent('pointermove', { clientX: 594, clientY: 13 }));
  assert.ok(!line().classList.contains('hot'), 'not lit on the notch dot');
  box.dispatchEvent(new dom.window.MouseEvent('pointerleave'));
  delete d.elementsFromPoint;
});

test('a work stream whose cards are all in frames draws no start line, and every blocker line still shows', async () => {
  const { splitStreams } = await import('../web/model/graph-data.js');
  const box = mount('framed');
  const lanes = { key: 'repo', lanes: [{ id: 'alpha', values: [] }], pools: [] };
  const nodes = ['A', 'B', 'C'].map(k => ({ id: `o:${k}`, kind: 'outcome', key: k, title: k, lane: 'alpha', stage: 'open' }));
  const data = splitStreams(nodes, [{ source: 'o:A', target: 'o:B', kind: 'blocks' }], lanes, 'alpha');
  const wires = frames => { drawGraph(root, data, { scope: 'framed', arrange: { frames } }); return [...box.querySelectorAll('.gwires path[data-b]')].map(p => `${p.getAttribute('class').includes('start') ? 'start' : 'wait'}>${p.dataset.b}`).sort(); };
  assert.deepEqual(wires([]), ['start>o:A', 'start>o:C', 'wait>o:B'], 'with no frame, the start node feeds each card nothing else feeds');
  const f = (id, members, x) => ({ id, title: id, x, y: 0, w: 400, h: 300, members });
  assert.deepEqual(wires([f('f1', ['o:A', 'o:B'], 0), f('f2', ['o:C'], 600)]), ['wait>o:B'], 'every card in a frame: no start line');
  assert.deepEqual(wires([f('f1', ['o:A', 'o:B'], 0)]), ['start>o:C', 'wait>o:B'], 'a card in no frame keeps its start line');
});

test('a line runs from the start node to the left middle of every frame, also after a frame is moved', async () => {
  const { splitStreams } = await import('../web/model/graph-data.js');
  const box = mount('framestart');
  const lanes = { key: 'repo', lanes: [{ id: 'alpha', values: [] }], pools: [] };
  const nodes = ['A', 'B', 'C', 'D'].map(k => ({ id: `o:${k}`, kind: 'outcome', key: k, title: k, lane: 'alpha', stage: 'open' }));
  const data = splitStreams(nodes, [{ source: 'o:A', target: 'o:B', kind: 'blocks' }], lanes, 'alpha');
  const f = (id, members, x) => ({ id, title: id, x, y: 0, w: 400, h: 300, members });
  drawGraph(root, data, { scope: 'framestart', arrange: { frames: [f('f1', ['o:A', 'o:B'], 0), f('f2', ['o:C'], 600)] } });
  const lines = [...box.querySelectorAll('.gwires path.start')].map(p => p.dataset.f ? `frame>${p.dataset.f}` : `card>${p.dataset.b}`).sort();
  assert.deepEqual(lines, ['card>o:D', 'frame>f1', 'frame>f2'], 'one line to each frame, none to a framed card, the unframed card keeps its own');
  assert.deepEqual([...box.querySelectorAll('.gwires path[data-b]:not(.start)')].map(p => p.dataset.b), ['o:B'], 'every blocker line still shows');
  const end = id => box.querySelector(`.gwires path[data-f="${id}"]`).getAttribute('d').trim().split(/[ ,]+/).slice(-2).map(Number);
  const drawn = id => { const s = box.querySelector(`.gfr[data-frame="${id}"]`).style; return [parseFloat(s.left), parseFloat(s.top) + parseFloat(s.height) / 2]; };
  assert.deepEqual(end('f2'), drawn('f2'), 'the line ends at the middle of the frame\'s left edge, as the frame is drawn');
  box._g.rewireFrame({ id: 'f2', x: 800, y: 40, w: 400, h: 500 });
  assert.deepEqual(end('f2'), [800, 290], 'a moved or sized frame keeps its line');
  drawGraph(root, data, { scope: 'framestart', arrange: { frames: [] } });
  assert.equal(box.querySelectorAll('.gwires path[data-f]').length, 0, 'no frames: no frame line');
});

test('four frames in a chain: the start node draws one line, to the first frame; a wait from another work stream does not count', async () => {
  const { splitStreams } = await import('../web/model/graph-data.js');
  const box = mount('framechain');
  const lanes = { key: 'repo', lanes: [{ id: 'alpha', values: [] }, { id: 'other', values: [] }], pools: [] };
  const nodes = ['A', 'B', 'C', 'D'].map(k => ({ id: `o:${k}`, kind: 'outcome', key: k, title: k, lane: 'alpha', stage: 'open' }))
    .concat({ id: 'o:X', kind: 'outcome', key: 'X', title: 'X', lane: 'other', stage: 'open' });
  const chain = [['A', 'B'], ['B', 'C'], ['C', 'D'], ['X', 'A']].map(([a, b]) => ({ source: `o:${a}`, target: `o:${b}`, kind: 'blocks' }));
  const data = splitStreams(nodes, chain, lanes, 'alpha');
  const f = (id, members, x) => ({ id, title: id, x, y: 0, w: 400, h: 300, members });
  const lines = frames => { drawGraph(root, data, { scope: 'framechain', arrange: { frames } }); return [...box.querySelectorAll('.gwires path.start')].map(p => p.dataset.f ? `frame>${p.dataset.f}` : `card>${p.dataset.b}`).sort(); };
  const four = [f('f1', ['o:A'], 0), f('f2', ['o:B'], 600), f('f3', ['o:C'], 1200), f('f4', ['o:D'], 1800)];
  assert.deepEqual(lines(four), ['frame>f1'], 'one root line, to the first frame');
  assert.deepEqual([...box.querySelectorAll('.gwires path[data-b]:not(.start)')].map(p => p.dataset.b).sort(), ['o:A', 'o:B', 'o:C', 'o:D'], 'every wait still shows');
  assert.deepEqual(lines([f('f1', ['o:A', 'o:B'], 0), f('f2', ['o:C', 'o:D'], 600)]), ['frame>f1'], 'a wait inside a frame does not count');
  assert.deepEqual(lines([f('f2', ['o:B', 'o:C'], 600), f('f3', ['o:D'], 1200)]), [], 'a frame that waits on a card in no frame gets none');
});

// A line to a card on its left. It goes around the cards, above or below them: no point of it lies on a card, so all of it shows and takes a click.
test('a line back to a card on its left goes around the cards between, and a click on its middle removes it', async t => {
  const { pathPoints } = await import('./helpers/path.mjs');
  const box = mount('back');
  const nodes = ['A', 'M', 'B'].map(k => ({ id: `o:${k}`, key: k, kind: 'outcome', stage: 'open', title: k }));
  const data = { nodes, links: [{ source: 'o:B', target: 'o:A', kind: 'blocks', n: 4 }] }; // A waits on B, which sits to its right
  let removed = null;
  const proto = Object.getPrototypeOf(d.createElement('div')), was = ['offsetWidth', 'offsetHeight'].map(k => [k, Object.getOwnPropertyDescriptor(proto, k)]);
  const gn = e => e.classList?.contains('gn');
  Object.defineProperty(proto, 'offsetWidth', { configurable: true, get() { return gn(this) ? 420 : 0; } }); // a card as a browser measures it
  Object.defineProperty(proto, 'offsetHeight', { configurable: true, get() { return gn(this) ? 120 : 0; } });
  t.after(() => { for (const [k, v] of was) if (v) Object.defineProperty(proto, k, v); else delete proto[k]; });
  const saved = { 'o:A': [0, 400], 'o:M': [480, 400], 'o:B': [960, 400] }; // one row: A, then M between, then B
  drawGraph(root, data, { scope: 'back', onUnlink: l => { removed = l; }, arrange: { saved } });
  const cards = [...box.querySelectorAll('.gn')].map(e => ({ x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: e.offsetWidth, h: e.offsetHeight }));
  assert.equal(cards.length, 3);
  for (const p of ['path[data-a]:not(.whit)', 'path.whit']) {
    const pts = pathPoints(box.querySelector(p).getAttribute('d'));
    const inside = pts.filter(([x, y]) => cards.some(c => x > c.x + 1 && x < c.x + c.w - 1 && y > c.y + 1 && y < c.y + c.h - 1));
    assert.equal(inside.length, 0, `${p}: no point of the line lies under a card (${inside.length} of ${pts.length} did)`);
  }
  const hit = box.querySelector('path.whit');
  assert.match(hit.querySelector('title').textContent, /^Remove: A waits on B, 4 outcome links$/);
  let under = () => [hit, box.querySelector('.gwires')];
  d.elementsFromPoint = () => under();
  hit.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 500, clientY: 300 }));
  hit.dispatchEvent(new dom.window.MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 500, clientY: 300 }));
  hit.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, button: 0, clientX: 500, clientY: 300 }));
  delete d.elementsFromPoint;
  assert.deepEqual(removed && [removed.from.key, removed.to.key], ['B', 'A'], 'the click removes the line');
});
