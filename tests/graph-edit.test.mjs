// Editing an outcome graph by hand: draw a line, click one off, drag a card up or down its column; each with an undo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chainOf, loopReason, linkEdit, unlinkEdit, waitsUnder, reorderLane, orderEdit } from '../web/model/graph-edit.js';
import { flow } from '../web/graph/layout.js';
import { graphHtml } from '../web/views/graph-chrome.js';

const node = (key, order) => ({ id: `o:${key}`, key, kind: 'outcome', order });
const link = (a, b) => ({ source: `o:${a}`, target: `o:${b}`, kind: 'blocks' });

test('a new line that closes a loop names the chain that makes it', () => {
  const links = [link('A', 'B'), link('B', 'C')];
  assert.deepEqual(chainOf(links, 'o:A', 'o:C'), ['o:A', 'o:B', 'o:C']);
  // C waits on A through B, so A waiting on C is a loop
  assert.equal(loopReason(links, node('C'), node('A')), 'C already waits on A through B, so this would make a loop');
  assert.equal(loopReason(links, node('A'), node('C')), null);
  assert.equal(loopReason([link('A', 'B')], node('B'), node('A')), 'B already waits on A, so this would make a loop');
});

test('a drawn line adds one wait, and its undo takes it off', () => {
  const e = linkEdit(node('A'), node('B'));
  assert.deepEqual(e.run, [{ path: 'tickets/B/blockers', body: { add: ['A'] } }]);
  assert.deepEqual(e.undo, [{ path: 'tickets/B/blockers', body: { remove: ['A'] } }]);
  assert.equal(e.text, 'B waits on A');
});

test('removing a line takes off the outcome links it stands for, folded outcomes too, and leaves crossing ticket links', () => {
  const outs = [
    { id: 'A', head: { id: 'A', blockers: [] }, kids: [{ id: 'A1', blockers: [] }] },
    { id: 'B', head: { id: 'B', blockers: ['A', 'A1'] }, kids: [{ id: 'B1', blockers: ['A1', 'X'] }] }, // A1 and B1's waits: ticket links
    { id: 'B2', head: { id: 'B2', parent: 'B', blockers: ['A'] }, kids: [] }, // folded into B's card
    { id: 'X', head: { id: 'X', blockers: [] }, kids: [] },
  ];
  assert.deepEqual(waitsUnder(outs, 'A', 'B'), [{ ticket: 'B', ids: ['A'] }, { ticket: 'B2', ids: ['A'] }]);
  const e = unlinkEdit(outs, node('A'), node('B'));
  assert.deepEqual(e.run, [{ path: 'tickets/B/blockers', body: { remove: ['A'] } }, { path: 'tickets/B2/blockers', body: { remove: ['A'] } }]);
  assert.deepEqual(e.undo.map(x => x.body), [{ add: ['A'] }, { add: ['A'] }]);
  assert.equal(e.text, 'B no longer waits on A: 2 outcome links removed', 'the undo bar counts the outcome links the line took off');
  assert.equal(unlinkEdit(outs.slice(0, 2), node('A'), node('B')).text, 'B no longer waits on A');
});

test('a card moved in its column takes the column places in the lane; no other card moves', () => {
  // lane order A B C D; the column holds B and D. D dragged above B.
  assert.deepEqual(reorderLane(['A', 'B', 'C', 'D'], ['D', 'B']), ['A', 'D', 'C', 'B']);
  const e = orderEdit(['A', 'B', 'C', 'D'], ['D', 'B'], 'D');
  assert.deepEqual(e.run.map(x => [x.path, x.body.order]), [['outcomes/A/place', 0], ['outcomes/D/place', 1], ['outcomes/C/place', 2], ['outcomes/B/place', 3]]);
  assert.deepEqual(e.undo.map(x => [x.path, x.body.order]), [['outcomes/A/place', 0], ['outcomes/B/place', 1], ['outcomes/C/place', 2], ['outcomes/D/place', 3]]);
  assert.equal(e.text, 'D now gets slots after A');
  assert.equal(orderEdit(['A', 'B'], ['B', 'A'], 'B').text, 'B now gets slots first');
});

test('on a workstream graph a column stacks its cards in slot order, whatever the wires say', () => {
  // S feeds both; P waits on Z only, so by wires alone P would sit below Q (Z is below). Slot order puts P first.
  const size = new Map(['__start', 'o:Z', 'o:Y', 'o:Q', 'o:P'].map(id => [id, { w: 420, h: 100 }]));
  const nodes = [{ id: '__start', kind: 'start', key: '__start' }, node('Y', 0), node('Z', 1), node('Q', 3), node('P', 2)];
  const links = [{ source: '__start', target: 'o:Y', kind: 'start' }, { source: '__start', target: 'o:Z', kind: 'start' }, link('Y', 'Q'), link('Z', 'P')];
  const y = (pos, id) => pos.get(id).y;
  const ws = flow({ nodes, links, ws: 'games' }, size, 420).pos;
  assert.ok(y(ws, 'o:P') < y(ws, 'o:Q'), 'P (slot 2) above Q (slot 3)');
  nodes[3] = node('Q', 1); nodes[4] = node('P', 5);
  const again = flow({ nodes, links, ws: 'games' }, size, 420).pos;
  assert.ok(y(again, 'o:Q') < y(again, 'o:P'), 'a new order moves the cards');
});

test('after a change the graph shows what changed with an Undo', () => {
  const html = graphHtml({ nodes: [node('A')], links: [] }, { undo: 'B waits on A' });
  assert.match(html, /class="gfloat gundo" role="status"><span>B waits on A<\/span><button type="button" class="tbtn" data-act="gundo">Undo<\/button>/);
  assert.doesNotMatch(graphHtml({ nodes: [node('A')], links: [] }, {}), /gundo/);
});
