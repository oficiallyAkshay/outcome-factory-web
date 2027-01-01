import test from 'node:test';
import assert from 'node:assert/strict';
import { jobsRunning } from '../web/core/jobs-running.js';

test('jobs running comes from the slots in use when the run list is empty', () => {
  assert.equal(jobsRunning({ runs: [], stats: { slots: { used: 5 } } }), 5);
});
test('jobs running takes the run list when it is the bigger count', () => {
  assert.equal(jobsRunning({ runs: [{ state: 'running' }, { state: 'done' }, { state: 'running' }], stats: { slots: { used: 1 } } }), 2);
});
test('jobs running is 0 when nothing is read', () => {
  assert.equal(jobsRunning({}), 0);
  assert.equal(jobsRunning({ runs: null, stats: { slots: { used: 'x' } } }), 0);
});
