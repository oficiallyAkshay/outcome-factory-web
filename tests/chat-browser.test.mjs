// The browser run of the chat cases (scripts/chat-browser.mjs): each case of a browser place has a check, so none is left skipped,
// and the result file counts a browser outcome as pass or fail, never as skipped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCases } from './chat-cases-list.mjs';
import { CHECKS, BROWSER_PLACES } from '../scripts/chat-browser.mjs';
import { buildResult } from '../scripts/chat-results.mjs';

test('every case that runs in Chrome or WebKit has a browser check, and no check is for an unknown case', () => {
  const keys = buildCases().filter(c => c.places.some(p => BROWSER_PLACES.includes(p))).map(c => c.key);
  assert.deepEqual(keys.filter(k => typeof CHECKS[k] !== 'function'), []);
  assert.deepEqual(Object.keys(CHECKS).filter(k => !keys.includes(k)), []);
});

test('a browser outcome fills its place, a case that passed only on a second try is a fail, and the Mac app stays skipped', () => {
  const cases = [{ key: 'flow.keys', places: ['chrome', 'webkit', 'mac-app'] }];
  const outcomes = [{ key: 'flow.keys', place: 'chrome', attempts: ['pass'] }, { key: 'flow.keys', place: 'webkit', attempts: ['fail', 'pass'] }];
  const r = buildResult({ cases, outcomes, commits: { app: 'a', engine: 'e' } });
  assert.deepEqual(r.rows.map(x => [x.place, x.result]), [['chrome', 'pass'], ['webkit', 'fail'], ['mac-app', 'skipped']]);
});
