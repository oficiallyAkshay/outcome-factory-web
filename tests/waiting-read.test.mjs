// What a proof line that is not met waits on comes from the engine's GET /api/waiting (web/ctl/waiting.js), read like every other
// engine route; an engine older than the route shows nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { missing, currentFetch, useFetch } from '../web/core/api.js';
import { waitingFor, setWaiting } from '../web/model/waiting.js';
import { readWaiting } from '../web/ctl/waiting.js';
import { makeEnv } from './fe-env.mjs';

const ROWS = { 'G-1:2': { blocked: false, rows: [{ what: 'The nightly count', url: 'https://github.com/o/r/blob/HEAD/x.yml#L4', ticket: null, line: null, state: null, expected: 1, exact: true, resolves: [] }] } };

test('the rows the engine sends show under their line; a line it does not name yet is still being worked out', async () => {
  try {
    const env = makeEnv({ 'GET waiting': { made: 1, lines: ROWS } });
    await readWaiting({ visibilityState: 'visible' });
    assert.deepEqual(env.calls.map(c => c.path), ['waiting']);
    assert.deepEqual(waitingFor('G-1', 2), ROWS['G-1:2']);
    assert.deepEqual(waitingFor('G-1', 3), { pending: true, blocked: false, rows: [] });
  } finally { setWaiting(null); }
});

test('an engine older than the route answers 404 once: nothing shows and it is not asked again', async () => {
  const env = makeEnv({ 'GET waiting': { status: 404, json: { error: 'not found' } } });
  await readWaiting({ visibilityState: 'visible' });
  assert.equal(waitingFor('G-1', 2), null, 'no rows, no pending line');
  assert.ok(missing.has('waiting'));
  await readWaiting({ visibilityState: 'visible' });
  assert.equal(env.calls.length, 1, 'the route is not asked again');
});

test('a hidden page reads nothing', async () => {
  const env = makeEnv({ 'GET waiting': { made: 1, lines: ROWS } });
  await readWaiting({ visibilityState: 'hidden' });
  assert.equal(env.calls.length, 0);
});

test('the demo answers the route with the rows of its outcome that waits on a run and a ticket', async () => {
  const before = currentFetch();
  try {
    makeEnv();
    (await import('../web/demo.js')).installDemo();
    await readWaiting({ visibilityState: 'visible' });
    const w = waitingFor('OF-50', 2);
    assert.deepEqual(w.rows.map(r => [r.what, r.ticket, r.exact]), [['Smaller scripts ship', 'OF-54', false], ['The nightly speed run', null, true]]);
    assert.ok(w.rows[1].expected > Date.now(), 'the next run is ahead');
  } finally { useFetch(before); setWaiting(null); }
});
