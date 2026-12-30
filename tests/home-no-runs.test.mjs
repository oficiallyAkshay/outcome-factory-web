// Home takes the work the factory filed while judging, and the work still expected, from GET /api/throughput: with a new engine it asks for no
// `runs` page and no single ticket. An older engine that sends neither field gets one read of the runs at most every 10 minutes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { readHome } from '../web/ctl/home.js';
import { fromEngine } from '../web/model/expected-extra.js';
import { makeEnv, engineRoutes } from './fe-env.mjs';

const H = S.home, T0 = Date.UTC(2026, 11, 23, 15, 0);
const base = { at: T0, paused: false, rates: { days: 7, hours: { build: 0.34 }, unitsPerHour: 0.57 }, streams: [], factory: { hours: 1, add: 0, work: 1, n: 1 } };
const rig = tp => {
  const env = makeEnv({ ...engineRoutes(), 'GET throughput': () => tp, 'GET cells': () => ({ local: [null], limits: {} }), 'GET meters': () => ({}), 'GET runs': () => [] });
  S.r = { ...S.r, view: 'home' }; Object.assign(H, { tp: undefined, cells: null, meters: null, stale: false, busy: false, runs: undefined });
  return env;
};

test('a new engine: Home reads no runs page and no ticket, and keeps the engine\'s figures', async () => {
  const self = { review: 1, proof: 0.5, open: 0, n: 2, hours: 168 };
  const env = rig({ ...base, selfFiled: self, expected: { perLine: 0.5, outcomes: 12, by: { main: { lines: 2, hours: 0.3 } } } });
  await readHome(); await readHome();
  assert.equal(env.sent('GET', /^(runs|tickets)/).length, 0);
  assert.deepEqual(H.tp.selfFiled, self);
  assert.equal(fromEngine(H.tp.expected).by.get('main').lines, 2);
});

test('an older engine: the runs are read once, and not again within 10 minutes', async () => {
  const env = rig(base);
  await readHome(); await readHome();
  assert.equal(env.sent('GET', /^runs/).length, 1);
});
