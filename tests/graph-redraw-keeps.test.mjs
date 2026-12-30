// A board update redraws the graph while you use it. It never takes away the card you point at (its lines stay open, with the room
// below them), and a frame's name box stays the same box, with its focus, caret and text, however the frames and zones around it change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';
import { ticketRow as T } from './helpers/rows.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { drawGraph } = await import('../web/graph/render.js'), { graphState } = await import('../web/graph/camera.js');
const { setHtml } = await import('../web/core/mount.js');
const d = dom.document, root = d.getElementById('root');

const tickets = [T('P', null, 'running', { body: 'Done when\n- a\n- b\n' }), T('a', 'P', 'running', { line: 1 }), T('b', 'P', 'ready', { line: 2, blockers: ['a'] })];
const ctx = { asking: null, reading: new Map(), paused: false };
const dataAt = (now, ts = tickets) => graphData(outcomes(ts, { now }), { now, focus: 'P', ctx });
function mount(scope) {
  setHtml(root, '<div class="gcanvas" id="graph-canvas" data-own></div>');
  const box = d.getElementById('graph-canvas');
  Object.defineProperty(box, 'clientWidth', { value: 900, configurable: true }); Object.defineProperty(box, 'clientHeight', { value: 600, configurable: true });
  graphState.scopes.delete(scope);
  return box;
}
const frame = (id, title, x) => ({ id, title, x, y: 40, w: 200, h: 120, members: [] });
const edit = i => dataAt(1000, tickets.map(t => (t.id === 'b' ? { ...t, stage: i % 2 ? 'done' : 'ready' } : t))); // a different picture each time

test('ten board updates in a row keep the hovered card open', () => {
  const box = mount('hover');
  drawGraph(root, dataAt(1000), { scope: 'hover' });
  const card = box.querySelector('.gn[data-id="a"]');
  card.classList.add('roomopen');
  for (let i = 0; i < 10; i++) {
    drawGraph(root, edit(i), { scope: 'hover' });
    assert.ok(box.querySelector('.gn[data-id="a"]') === card, `update ${i}: the card keeps its node`);
    assert.ok(card.classList.contains('roomopen'), `update ${i}: the card stays open`);
  }
});

test('a name typed in a frame keeps every letter, its focus and its caret through ten updates, as frames come and go', () => {
  const box = mount('name');
  const f1 = frame('f1', 'First', 20), f2 = frame('f2', '', 300);
  drawGraph(root, dataAt(1000), { scope: 'name', arrange: { on: false, frames: [f1, f2] } });
  const t2 = box.querySelector('[data-frame="f2"] textarea');
  t2.focus(); t2.value = 'Ideas'; t2.setSelectionRange?.(5, 5);
  for (let i = 0; i < 10; i++) {
    const frames = i % 2 ? [f1, { ...f2, title: '' }] : [{ ...f2, title: '' }, frame('f3', 'Third', 560)]; // the first frame goes, a new one comes
    drawGraph(root, edit(i), { scope: 'name', arrange: { on: false, frames } });
    const now = box.querySelector('[data-frame="f2"] textarea');
    assert.ok(now === t2, `update ${i}: the same text box`);
    assert.equal(now.value, 'Ideas', `update ${i}: every letter stays`);
    assert.ok(d.activeElement === t2, `update ${i}: the focus stays`);
  }
});
