import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flow } from '../web/graph/layout.js';

test('parked work holds no slot, so the first loose card is in column one', () => {
  const nodes = [{ id: 'u', parked: true }, { id: 'a' }, { id: 'b' }, { id: 'c' }];
  const size = new Map(nodes.map(n => [n.id, { w: 320, h: 80 }]));
  const { pos } = flow({ nodes, links: [{ source: 'b', target: 'c' }] }, size, 320);
  assert.equal(pos.get('a').x, pos.get('b').x);
});
