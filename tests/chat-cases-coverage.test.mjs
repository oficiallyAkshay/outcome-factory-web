// The case list against the tests: a case with no test that names its key turns this red; so does a case that was left out of the list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { buildCases, untested, NEEDS_REAL_RUN } from './chat-cases-list.mjs';
import { CONTRACT_KINDS, CONTRACT_ROUTES } from '../web/chat-contracts.js';
import { buildResult, verdict } from '../scripts/chat-results.mjs';

const dir = new URL('.', import.meta.url);
const sources = Object.fromEntries(readdirSync(dir).filter(f => f.startsWith('chat-cases-') && f.endsWith('.test.mjs') && f !== 'chat-cases-coverage.test.mjs').map(f => [f, readFileSync(new URL(f, dir), 'utf8')]));

test('[coverage] every chat case has a test that names its key', () => {
  assert.deepEqual(untested(buildCases(), sources), []);
});

test('[coverage] a contract action with no test turns the check red', () => {
  const cases = buildCases();
  assert.ok(cases.length > CONTRACT_KINDS.length * CONTRACT_ROUTES.length);
  const extra = [...cases, { key: 'object.question.brand-new-action', text: 'new', places: ['chrome'] }];
  assert.deepEqual(untested(extra, sources), ['object.question.brand-new-action']);
});

test('[coverage] every kind and route the contracts hold is on the list', () => {
  const keys = buildCases().map(c => c.key);
  for (const k of CONTRACT_KINDS) for (const r of CONTRACT_ROUTES) assert.ok(keys.includes(`object.${k}.${r}`));
  assert.ok(NEEDS_REAL_RUN.every(k => keys.includes(k)));
});

test('[coverage] the result file never counts a skip as a pass, nor a retried pass', () => {
  assert.equal(verdict(['pass']), 'pass');
  assert.equal(verdict([]), 'skipped');
  assert.equal(verdict(['skip']), 'skipped');
  assert.equal(verdict(['fail', 'pass']), 'fail');
  const cases = [{ key: 'a', places: ['chrome', 'webkit'] }];
  const r = buildResult({ cases, outcomes: [{ key: 'a', place: 'chrome', attempts: ['pass'] }], commits: { app: 'x', engine: 'y' } });
  assert.deepEqual([r.pass, r.fail, r.skipped], [1, 0, 1]);
  assert.equal(r.rows.find(x => x.place === 'webkit').result, 'skipped');
});

test('[coverage] the runner reads a test line by its key and a retried pass stays a fail', async () => {
  const { readTap, outcomesOf } = await import('../scripts/chat-run.mjs');
  const tap = 'ok 1 - [flow.answer] a\nnot ok 2 - [state.never] b\nok 3 - [flow.keys] c # SKIP\nok 4 - no key here';
  assert.deepEqual(readTap(tap), [{ key: 'flow.answer', attempt: 'pass' }, { key: 'state.never', attempt: 'fail' }, { key: 'flow.keys', attempt: 'skip' }]);
  const o = outcomesOf([[{ key: 'k', attempt: 'fail' }], [{ key: 'k', attempt: 'pass' }]]);
  assert.equal(verdict(o[0].attempts), 'fail');
});

test('[coverage] the Mac app run covers each case whose places name the Mac app, and its outcomes fill the result file', async () => {
  const { macCases } = await import('../scripts/chat-mac/run.mjs');
  const { mergeMac } = await import('../scripts/chat-run.mjs');
  const { KNOWN_RED } = await import('./chat-cases-list.mjs');
  const keys = macCases();
  assert.deepEqual(keys, buildCases().filter(c => c.places.includes('mac-app')).map(c => c.key));
  assert.ok(keys.length >= 4);
  const probe = readFileSync(new URL('../scripts/chat-mac/probe.js', import.meta.url), 'utf8');
  for (const k of keys) assert.ok(probe.includes(`CASE === '${k}'`), `the probe has no body for ${k}`);
  for (const r of KNOWN_RED) assert.ok(keys.includes(r.key), `${r.key} is known red but is no Mac app case`);
  const cases = buildCases().map(c => ({ ...c, places: ['dom', ...c.places] }));
  const first = buildResult({ cases, outcomes: [], commits: { app: 'x', engine: 'y' } });
  assert.ok(first.rows.some(r => r.place === 'mac-app' && r.result === 'skipped'));
  const merged = mergeMac(first, keys.map(key => ({ key, place: 'mac-app', attempts: key === keys[0] ? ['fail', 'pass'] : ['pass'] })));
  assert.deepEqual(merged.rows.filter(r => r.place === 'mac-app' && r.result === 'skipped'), []);
  assert.equal(merged.rows.find(r => r.key === keys[0] && r.place === 'mac-app').result, 'fail', 'a pass on a second try is a fail');
  assert.equal(merged.skipped, first.skipped - keys.length);
  assert.equal(merged.pass + merged.fail + merged.skipped, first.rows.length);
});

test('[coverage] the workflow builds the Mac app and runs the cases in it, then merges their outcomes', () => {
  const y = readFileSync(new URL('../.github/workflows/chat-cases.yml', import.meta.url), 'utf8');
  assert.match(y, /mac:\n\s+runs-on: macos-latest/);
  assert.match(y, /\.\/mac\/build\.sh/);
  assert.match(y, /node scripts\/chat-mac\/run\.mjs/);
  assert.match(y, /node scripts\/chat-run\.mjs --merge/);
});
