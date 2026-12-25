import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../web/core/timing.js';

test('the named waits exist, in milliseconds, with the values the page was tuned to', () => {
  const want = { POLL_MS: 5000, CALM_MS: 1500, RETRY_MS: 30000, READ_TIMEOUT_MS: 45000, START_TIMEOUT_MS: 10000, FLY_MS: 420 };
  for (const [k, v] of Object.entries(want)) assert.equal(T[k], v, k);
});

test('every wait is a positive whole number of milliseconds and named with an _MS suffix', () => {
  for (const [k, v] of Object.entries(T)) { assert.match(k, /_MS$/, k); assert.ok(Number.isInteger(v) && v > 0, k); }
});
