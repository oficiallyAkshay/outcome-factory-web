import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitStreams } from '../web/model/graph-data.js';

test('a wait on parked work draws no wire, and the card hangs from the root', () => {
  const nodes = [{ id: 'u', key: 'u', lane: 'a', title: 'Unplaced work' }, { id: 'c', key: 'c', lane: 'a', title: 'Delta' }];
  const lanes = { lanes: [{ id: 'a', values: [] }] };
  const g = splitStreams(nodes, [{ source: 'u', target: 'c', kind: 'blocks' }], lanes, 'a');
  assert.deepEqual(g.links.map(l => [l.source, l.target]), [['__start', 'c']]);
});

test('another workstream that only parked work waits on adds no node', () => {
  const nodes = [{ id: 'u', key: 'u', lane: 'a', title: 'Unplaced work' }, { id: 'x', key: 'x', lane: 'b', title: 'Other' }];
  const lanes = { lanes: [{ id: 'a', values: [] }, { id: 'b', values: [] }] };
  const g = splitStreams(nodes, [{ source: 'x', target: 'u', kind: 'blocks' }], lanes, 'a');
  assert.deepEqual(g.nodes.map(n => n.id), ['__start', 'u']);
});
