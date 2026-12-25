// The data path: what one read, one answer and one write cost the engine, and that the page never shows data from before a write.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { get, post, missing, currentFetch, useFetch } from '../web/core/api.js';
import { load } from '../web/ctl/load.js';
import { submitAnswer } from '../web/ctl/answer.js';
import { chase, chasingIds, stopChasing } from '../web/ctl/fresh.js';
import { syncClock, clockOn } from '../web/ctl/load.js';
import { forgetFresh } from '../web/ctl/fresh.js';
import { makeEnv, engineRoutes, T, Qe, later } from './fe-env.mjs';

// The page's waits run at once (and are listed), so a whole answer plays out in a moment.
const realST = globalThis.setTimeout, delays = [];
beforeEach(() => { delays.length = 0; forgetFresh(); globalThis.setTimeout = (fn, ms) => { delays.push(ms); return realST(fn, 0); }; });
afterEach(async () => { stopChasing(); globalThis.setTimeout = realST; await new Promise(r => realST(r, 10)); });
const idle = () => new Promise(r => realST(r, 30));

// An outcome P with 6 waiting tickets that ask, and 4 ready ones.
const waiting = Array.from({ length: 6 }, (_, i) => `W${i}`), ready = Array.from({ length: 4 }, (_, i) => `R${i}`);
const board = (over = {}) => [T('P', null, 'running'), ...waiting.map(id => T(id, 'P', 'waiting', over[id])), ...ready.map(id => T(id, 'P', 'ready', over[id]))];
const rowsFor = ids => ids.map((id, i) => ({ ticket: id, round: 1, at: i + 1, text: 'Which?', choices: [{ label: 'Yes' }, { label: 'No' }] }));
const details = Object.fromEntries([...waiting.map(id => [id, { id, entries: [Qe(1)] }]), ...ready.map(id => [id, { id, entries: [] }]), ['P', { id: 'P', entries: [] }]]);
const detailGets = env => env.calls.filter(c => c.method === 'GET' && /^tickets\/[^/?]+$/.test(c.path));

test('a full read with nothing changed does not read the tickets again', async () => {
  const env = makeEnv(engineRoutes({ tickets: board(), details, questions: rowsFor(waiting) }));
  env.setRoute({ view: 'outcomes', id: 'P' }, '#/outcomes/P');
  await load();
  const first = detailGets(env).length;
  assert.ok(first >= 10, `the first read fills every detail (${first})`);
  env.calls.length = 0;
  await load(); await load();
  assert.equal(detailGets(env).length, 0, 'two more reads of the same board: no ticket is read');
  assert.equal(env.calls.filter(c => /^tickets\?/.test(c.path)).length, 2, 'the list itself is still read each time');
});

test('only a ticket whose row changed is read again, and the ticket on screen every time', async () => {
  const env = makeEnv(engineRoutes({ tickets: board(), details, questions: rowsFor(waiting) }));
  env.setRoute({ view: 'outcomes', id: 'P', ticket: 'R1' }, '#/outcomes/P/overview/R1');
  await load(); env.calls.length = 0;
  env.routes['GET tickets?limit=500&offset=0'] = board({ W3: { updated: 2 } });
  await load();
  assert.deepEqual(detailGets(env).map(c => c.path).sort(), ['tickets/R1', 'tickets/W3'], 'the changed row and the open ticket');
});

test('a question the engine lists but the detail lacks is read, once', async () => {
  const env = makeEnv(engineRoutes({ tickets: board(), details: { ...details, W2: { id: 'W2', entries: [] } }, questions: rowsFor(waiting) }));
  env.setRoute({ view: 'graph' }, '#/graph');
  await load();
  env.routes['GET tickets/W2'] = { id: 'W2', entries: [Qe(1)] };
  env.calls.length = 0; await load();
  assert.deepEqual(detailGets(env).map(c => c.path), ['tickets/W2']);
  env.calls.length = 0; await load();
  assert.equal(detailGets(env).length, 0, 'now it holds the question');
});

test('pruning a ticket takes everything read about it', async () => {
  const env = makeEnv(engineRoutes({ tickets: board(), details, questions: [] }));
  env.setRoute({ view: 'graph' }, '#/graph');
  await load();
  S.detail.GONE = { id: 'GONE', entries: [] }; S.why.GONE = { text: 'x' }; S.whyKey.GONE = 'k'; S.ci.GONE = { pr: 1 }; S.detailAt.GONE = 'r';
  await load();
  for (const part of ['detail', 'why', 'whyKey', 'ci', 'detailAt']) assert.equal('GONE' in S[part], false, part);
});

// An engine where answering W0 makes it ready on the second read after the answer.
function answering() {
  let reads = 0, sent = false;
  const stage = id => (id === 'W0' && sent && reads > 1 ? 'ready' : 'waiting');
  const env = makeEnv(engineRoutes({ tickets: [], details, questions: [], extra: {
    'GET tickets?limit=500&offset=0': () => board().map(t => (t.id === 'W0' ? { ...t, stage: stage('W0'), updated: sent ? 5 : 1 } : t)),
    'GET tickets/W0': () => { if (sent) reads++; return { id: 'W0', parent: 'P', stage: stage('W0'), entries: stage('W0') === 'ready' ? [] : [Qe(1)] }; },
    'GET questions?state=open&limit=1000': () => rowsFor(waiting.filter(id => id !== 'W0' || stage('W0') === 'waiting')),
    'POST tickets/W0/answer': () => { sent = true; return { ok: true }; },
  } }));
  return env;
}

test('an answer from the Needs page is not left reading: every path clears the mark', async () => {
  const env = answering();
  env.setRoute({ view: 'needs', ticket: 'W0' }, '#/needs/W0');
  await load();
  S.pick.W0 = 'A';
  await submitAnswer('W0', '', { where: 'page' });
  assert.ok(S.reading.has('W0'), 'reading while the engine has not read it');
  for (let i = 0; i < 40 && S.reading.size; i++) await idle();
  assert.equal(S.reading.size, 0, 'cleared once the ticket left Needs you');
  assert.equal(chasingIds().length, 0);
});

test('one answer costs a bounded number of reads, with one loop and growing waits', async () => {
  const env = answering();
  env.setRoute({ view: 'needs', ticket: 'W0' }, '#/needs/W0');
  await load();
  env.calls.length = 0;
  S.pick.W0 = 'A';
  await submitAnswer('W0', '', { where: 'page' });
  for (let i = 0; i < 40 && S.reading.size; i++) await idle();
  assert.equal(S.reading.size, 0);
  const full = env.calls.filter(c => /^tickets\?limit/.test(c.path)).length;
  assert.ok(full <= 2, `at most two full reads for one answer (${full})`);
  assert.ok(env.calls.length <= 25, `one answer: ${env.calls.length} requests in all`);
});

test('when the engine never reads the answer the loop still ends: waits double to a cap and stop', async () => {
  const env = makeEnv(engineRoutes({ tickets: board(), details, questions: rowsFor(waiting), extra: { 'POST tickets/W0/answer': { ok: true } } }));
  env.setRoute({ view: 'needs', ticket: 'W0' }, '#/needs/W0');
  await load(); delays.length = 0; env.calls.length = 0;
  S.pick.W0 = 'A';
  const realNow = Date.now; let t = realNow(); Date.now = () => (t += 4000); // each look at the clock is 4 s later
  try { await submitAnswer('W0', '', { where: 'page' }); for (let i = 0; i < 60 && (S.reading.size || chasingIds().length); i++) await idle(); } finally { Date.now = realNow; }
  const waits = delays.filter(d => d >= 1500);
  assert.deepEqual(waits.slice(0, 4), [1500, 3000, 6000, 8000], 'waits double up to the cap');
  assert.ok(waits.length <= 12, `the loop ends (${waits.length} waits)`);
  assert.equal(S.reading.size, 0);
});

test('three answers and a new ticket share one loop', async () => {
  const env = answering();
  env.setRoute({ view: 'graph' }, '#/graph');
  await load();
  let a, b;
  chase('W1', { done: () => false, until: 1e9, wait: () => new Promise(() => {}) });
  chase('W2', { done: () => false, until: 1e9, wait: () => new Promise(() => {}) });
  chase('NEW', { done: () => false, until: 1e9, full: true, wait: () => new Promise(() => {}) });
  assert.deepEqual(chasingIds().sort(), ['NEW', 'W1', 'W2']);
  void a; void b; void env;
});

test('a read that a write overtook is dropped: the page never shows the data from before the write', async () => {
  let name = 'old', held = later(), calls = 0;
  const env = makeEnv(engineRoutes({ tickets: [], details: {}, questions: [], extra: {
    'GET tickets?limit=500&offset=0': async () => { const n = ++calls; const seen = name; if (n === 1) await held.p; return [T('P', null, 'running', { title: seen })]; },
    'POST events': () => { name = 'new'; return { ok: true }; },
  } }));
  env.setRoute({ view: 'graph' }, '#/graph');
  const slow = load();                // starts before the write and is answered after it, with the old title
  await idle();
  await post('events', { type: 'x' }); // the write
  const fresh = load();               // must not join the read that began before the write
  held.resolve();
  await Promise.all([slow, fresh]);
  assert.equal(S.tickets[0].title, 'new');
  assert.ok(calls >= 2);
});

test('a full read joins one already running when no write happened between', async () => {
  const env = makeEnv(engineRoutes({ tickets: board(), details, questions: [] }));
  env.setRoute({ view: 'graph' }, '#/graph');
  const a = load(), b = load();
  assert.equal(a, b);
  await a;
  assert.equal(env.calls.filter(c => /^tickets\?limit/.test(c.path)).length, 1);
});

test('the lessons fixture answers through the api layer and leaves the global fetch alone', async () => {
  const env = makeEnv({ 'GET runs?limit=60': [{ id: 'r1' }] });
  const before = globalThis.fetch, inner = currentFetch();
  try {
    await assert.rejects(get('lessons'), /404/);
    (await import('../web/fixtures/lessons.js')).installLessonsFixture('', { fallback: true });
    assert.equal(globalThis.fetch, before, 'the global fetch is not replaced');
    const rows = await get('lessons');
    assert.ok(rows.length > 5 && rows.every(r => r.sample), 'an engine without the route gets the sample rows');
  } finally { useFetch(inner); }
  void env; void missing;
});

test('the running-time clock runs only while something runs', async () => {
  makeEnv();
  S.runs = [];
  syncClock(); assert.equal(clockOn(), false, 'an idle board ticks nothing');
  S.runs = [{ id: 'r', state: 'running', ticket: 'x' }];
  syncClock(); assert.equal(clockOn(), true);
  S.runs = [];
  syncClock(); assert.equal(clockOn(), false, 'stopped when the last run ended');
});
