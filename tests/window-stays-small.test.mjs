// A day of board changes, replayed fast through the page's own full read: what the page holds about tickets must not grow with the
// number of tickets that have come and gone. (Measured: before the fix, waitWhy held one entry per run that ever waited on a check.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, T, engineRoutes } from './fe-env.mjs';
import { S, flush } from '../web/core/store.js';
import { load, noteStep } from '../web/ctl/load.js';

test('a day of tickets coming and going leaves no per-ticket entry behind for a ticket the engine no longer lists', async () => {
  let tickets = [], next = 0;
  const env = makeEnv(engineRoutes({ tickets: [] }));
  env.routes['GET tickets?limit=500&offset=0'] = () => tickets;
  const STEPS = 288; // a day at one burst of changes every five minutes
  for (let s = 0; s < STEPS; s++) {
    for (let j = 0; j < 3; j++) tickets.push(T(`T-${next++}`, null, 'waiting'));
    tickets = tickets.slice(-30);
    for (const t of tickets) env.routes[`GET tickets/${t.id}`] = { ...t, entries: [] };
    noteStep({ run: `${tickets.at(-1).id}#1`, state: 'waiting', id: 'build/merge', output: { error: 'rate limit', retryAt: 1 } });
    await load(); flush(); env.frame(); env.calls.length = 0;
    for (const k of Object.keys(env.routes)) if (k.startsWith('GET tickets/T-')) delete env.routes[k];
  }
  const listed = new Set(tickets.map(t => t.id));
  for (const store of ['waitWhy', 'metrics', 'metricsAt', 'detail', 'detailAt', 'why', 'ci']) {
    const stale = Object.keys(S[store]).filter(id => !listed.has(id));
    assert.deepEqual(stale, [], `${store} keeps ${stale.length} ticket(s) the engine no longer lists (of ${next} seen)`);
  }
});
