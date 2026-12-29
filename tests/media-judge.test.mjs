// The waiting list cannot go stale: a waiting case that passes turns the run red, and so does a case off the list that fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import { judge } from '../scripts/media/judge.mjs';
import { buildMediaResult } from '../scripts/media-run.mjs';

const rows = r => [{ key: 'file-missing.one', place: 'chrome', result: r }, { key: 'file-missing.one', place: 'webkit', result: 'pass' }];
const wait = [{ key: 'file-missing.one', places: ['chrome'], ticket: 'FIX-7', why: 'no Try again yet' }];

test('[judge] a waiting case that passes turns the run red', () => {
  assert.deepEqual(judge(rows('pass'), wait).map(f => [f.kind, f.key, f.place]), [['stale', 'file-missing.one', 'chrome']]);
});
test('[judge] a waiting case that fails is allowed, and a case off the list that fails turns the run red', () => {
  assert.deepEqual(judge(rows('fail'), wait), []);
  assert.deepEqual(judge(rows('fail'), []).map(f => f.kind), ['fail']);
});
test('[judge] a waiting case holds only in the places its entry names', () => {
  const r = [{ key: 'file-missing.one', place: 'webkit', result: 'fail', why: 'x' }];
  assert.deepEqual(judge(r, wait).map(f => f.kind), ['fail']);
});
test('[judge] a case that did not run is a fault, and an entry with no open ticket is a fault', () => {
  assert.deepEqual(judge([{ key: 'a.b', place: 'chrome', result: 'skipped' }], []).map(f => f.kind), ['skipped']);
  assert.deepEqual(judge([], [{ key: 'a.b', ticket: 'soon' }]).map(f => f.kind), ['no-ticket']);
});
test('[judge] the result file counts every case in every place, names both commits, and a missing outcome is skipped', () => {
  const cases = [{ key: 'one-scroll.four', place: 'chrome' }, { key: 'one-scroll.four', place: 'mac-app' }];
  const r = buildMediaResult({ cases, waiting: [], commits: { app: 'a', engine: 'e' }, outcomes: [{ key: 'one-scroll.four', place: 'chrome', attempts: ['fail', 'pass'] }] });
  assert.deepEqual(r.rows.map(x => x.result), ['fail', 'skipped']);
  assert.deepEqual(r.faults.map(f => f.kind), ['fail', 'skipped']);
  assert.deepEqual(r.commits, { app: 'a', engine: 'e' });
});
