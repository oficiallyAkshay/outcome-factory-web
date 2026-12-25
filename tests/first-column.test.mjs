import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laneFlow } from '../web/graph/layout.js';

const world = ids => ({ byId: new Map(ids.map(id => [id, { id, kind: 'outcome' }])), size: new Map(ids.map(id => [id, { w: 320, h: 80 }])) });
const links = [{ source: 'b', target: 'c' }, { source: 'c', target: 'd' }];

test('the top-ranked outcome of a lane takes column one, even with no wire', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'], { byId, size } = world(ids);
  const at = laneFlow(ids, links, byId, size);
  assert.equal(at.get('a').x, 0);
  for (const id of ['b', 'c', 'd', 'e']) assert.ok(at.get(id).x > 0, id);
});

test('a top-ranked outcome in a smaller group leads with its group', () => {
  const ids = ['x', 'y', 'b', 'c', 'd'], { byId, size } = world(ids);
  const at = laneFlow(ids, [...links, { source: 'x', target: 'y' }], byId, size);
  assert.equal(at.get('x').x, 0);
  assert.ok(at.get('b').x > at.get('x').x);
});
