// A window that leaves the graph holds none of its cards: the camera and the last click keep no node of a page that is gone.
// Measured in a real Chrome on a made-up 6,400-ticket board: after the graph, the page kept about 50,000 nodes with 108 elements on screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';
import { ticketRow as T } from './helpers/rows.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { drawGraph } = await import('../web/graph/render.js'), { graphState, releaseGraph } = await import('../web/graph/camera.js');
const { setHtml } = await import('../web/core/mount.js');
const d = dom.document, root = d.getElementById('root');

test('after the graph is left, the camera and the last click hold no node that is off the page', () => {
  const tickets = [T('P', null, 'running', { body: 'Done when\n- a\n' }), T('a', 'P', 'running', { line: 1 })];
  setHtml(root, '<div class="gcanvas" id="graph-canvas" data-own></div>');
  const box = d.getElementById('graph-canvas');
  Object.defineProperty(box, 'clientWidth', { value: 900, configurable: true }); Object.defineProperty(box, 'clientHeight', { value: 600, configurable: true });
  drawGraph(root, graphData(outcomes(tickets, { now: 1000 }), { now: 1000, focus: 'P', ctx: { asking: null, reading: new Map(), paused: false } }), { scope: 'gone' });
  assert.ok(graphState.cam?.box === box, 'the camera holds the box it drew');
  graphState.lastClick = { id: 'a', t: 1, el: box.querySelector('.gn') };
  releaseGraph();
  assert.ok(graphState.cam && graphState.lastClick.el, 'a graph that is still on the page keeps both');
  setHtml(root, '<p>Another page</p>');
  releaseGraph();
  assert.equal(graphState.cam, null, 'the camera was let go');
  assert.equal(graphState.lastClick.el, null, 'the last click holds no card');
});

test('every draw of a page lets the graph go', () => {
  assert.match(readFileSync(new URL('../web/draw.js', import.meta.url), 'utf8'), /drawCharts\(main\);\s*releaseGraph\(\)/);
});
