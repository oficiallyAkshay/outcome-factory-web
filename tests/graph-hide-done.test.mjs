// Hide done: a workstream's graph can leave its done outcomes off, and the choice is kept per workstream.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';

const T = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', updated: 1, ...extra });

test('hideDone leaves done outcomes off the graph, and keeps the open ones', () => {
  const now = 1000;
  const ts = [T('A', null, 'done', { body: 'Done when\n- a\n' }), T('a1', 'A', 'done', { line: 1 }), T('B', null, 'ready', { body: 'Done when\n- b\n' }), T('b1', 'B', 'ready', { line: 1 })];
  const outs = outcomes(ts, { now, runs: [] });
  const keys = o => graphData(outs, { now, filter: 'all', ...o }).nodes.filter(n => n.kind === 'outcome').map(n => n.key).sort();
  assert.deepEqual(keys({}), ['A', 'B'], 'the done outcome shows by default');
  assert.deepEqual(keys({ hideDone: true }), ['B'], 'Hide done leaves it off');
});
