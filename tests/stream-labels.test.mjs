// A work stream's graph draws its own start label and the label of each other stream it waits on clear of each other
// and of every card: the stream that does not run (the catch-all one) placed no start label, so it fell on the corner
// where the other stream's label sits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';
import { splitStreams } from '../web/model/graph-data.js';

const dom = makeDom('<div id="root"></div>');
dom.install();
// The test DOM measures nothing: a card is as wide as the graph sets it, a label 32px high and a short card 60px.
const proto = Object.getPrototypeOf(dom.document.createElement('div'));
Object.defineProperty(proto, 'offsetWidth', { configurable: true, get() { return parseFloat(this.style.width) || 0; } });
Object.defineProperty(proto, 'offsetHeight', { configurable: true, get() { return this.classList.contains('start') ? 32 : 60; } });
const { drawGraph } = await import('../web/graph/render.js');
const d = dom.document, root = d.getElementById('root');

const nodes = [
  { id: 'o:C1', key: 'C1', title: 'Wait on the engine', kind: 'outcome', lane: 'cross-repo', stage: 'open', order: 0 },
  { id: 'o:C2', key: 'C2', title: 'Ship it', kind: 'outcome', lane: 'cross-repo', stage: 'open', order: 1 },
  { id: 'o:N1', key: 'N1', title: 'Engine part', kind: 'outcome', lane: 'beta', stage: 'open' },
];
const links = [{ source: 'o:N1', target: 'o:C1', kind: 'blocks' }];
const boxes = box => [...box.querySelectorAll('.gn')].map(e => ({ id: e.dataset.id, x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: e.offsetWidth, h: e.offsetHeight }));
const meet = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

for (const catchAll of [false, true]) {
  test(`the Cross Repo graph with an outcome linked to a Beta outcome: no two labels or cards overlap (${catchAll ? 'does not run' : 'runs'})`, () => {
    const lanes = { lanes: [{ id: 'cross-repo', values: [], catchAll }, { id: 'beta', values: [] }] };
    const data = splitStreams(nodes, links, lanes, 'cross-repo');
    root.innerHTML = '<div class="gcanvas" id="graph-canvas" data-own></div>';
    const box = d.getElementById('graph-canvas');
    Object.defineProperty(box, 'clientWidth', { value: 1200, configurable: true }); Object.defineProperty(box, 'clientHeight', { value: 700, configurable: true });
    drawGraph(root, data, { scope: `ws:cross-repo:${catchAll}` });
    const all = boxes(box);
    assert.deepEqual(all.map(b => b.id).sort(), ['__start', 'o:C1', 'o:C2', 'ws:beta'], 'only this stream and the stream it waits on are drawn');
    for (const a of all) for (const b of all) if (a.id < b.id) assert.ok(!meet(a, b), `${a.id} ${JSON.stringify(a)} covers ${b.id} ${JSON.stringify(b)}`);
  });
}
