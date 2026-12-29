import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { onDraw, flush } from '../web/core/store.js';
import { missing } from '../web/core/api.js';
import { load, loadDetails, readDetail, reread, begin, noteStep, setLive, startLive } from '../web/ctl/load.js';
import { makeEnv, engineRoutes, T, Qe, later } from './fe-env.mjs';
import { CALM_MS, POLL_MS } from '../web/core/timing.js';

const tickets = [T('P', null, 'running'), T('P-1', 'P', 'waiting'), T('P-2', 'P', 'ready')];
const details = { 'P-1': { id: 'P-1', entries: [Qe(1)] }, 'P-2': { id: 'P-2', entries: [] }, P: { id: 'P', entries: [] } };

test('a full read fills the raw state, derives the outcomes and asks for one draw', async () => {
  const env = makeEnv(engineRoutes({ tickets, details, questions: [{ ticket: 'P-1', round: 1, at: 1, text: 'Which?', choices: [{ label: 'Yes' }] }] }));
  const draws = []; onDraw(w => draws.push(w));
  env.setRoute({ view: 'outcomes', id: 'P' }, '#/outcomes/P');
  await load();
  assert.equal(S.tickets.length, 3);
  assert.equal(S.outs.length, 1);
  assert.equal(S.tv.find(t => t.id === 'P-1').stage, 'waiting');
  assert.deepEqual([...S.asking], ['P-1']);
  assert.equal(S.live, 'polling', 'read worked and no stream is open: polling');
  assert.ok(S.detail['P-1'].entries.length);
  assert.equal(S.error, null);
  env.frame();
  assert.ok(draws.includes('all'));
  assert.equal(draws.filter(d => d === 'all').length, 1, 'one page draw however many steps asked');
});

test('the first read draws the outcomes before the waiting tickets\' details finish, and draws them again when they do', async () => {
  const { load: firstLoad } = await import('../web/ctl/load.js?first'); // a fresh copy: nothing drawn yet
  const env = makeEnv(engineRoutes({ tickets, details }));
  const held = later();
  env.routes['GET tickets/P-1'] = () => held.p;
  const draws = []; onDraw(w => draws.push(w));
  env.setRoute({ view: 'graph' }, '#/graph');
  const done = firstLoad();
  for (let i = 0; i < 50 && !env.sent('GET', /^tickets\/P-1$/).length; i++) await new Promise(r => setImmediate(r));
  env.frame();
  assert.equal(S.outs.length, 1, 'the outcomes are there while a detail read waits');
  assert.equal(S.detail['P-1'], undefined);
  assert.deepEqual(draws.filter(d => d === 'all'), ['all'], 'the page is drawn before the detail read ends');
  held.resolve(details['P-1']);
  await done; env.frame();
  assert.ok(S.detail['P-1'].entries.length);
  assert.equal(draws.filter(d => d === 'all').length, 2, 'the details fill in with one more draw');
});

test('a read that changes nothing redraws only the bar; a change redraws the page', async () => {
  const env = makeEnv(engineRoutes({ tickets, details }));
  const draws = []; onDraw(w => draws.push(w));
  env.setRoute({ view: 'graph' }, '#/graph');
  await load(); env.frame();
  draws.length = 0;
  await load(); env.frame();
  assert.deepEqual(draws, ['bar']);
  env.routes['GET tickets?limit=500&offset=0'] = [...tickets, T('P-3', 'P', 'ready')];
  draws.length = 0;
  await load(); env.frame();
  assert.deepEqual(draws, ['all']);
  // a check that turns red on the open ticket is a change too (it was left out of the old signature)
  env.setRoute({ view: 'outcomes', id: 'P', tab: 'tickets', ticket: 'P-2' }, '#/outcomes/P/tickets/P-2');
  env.routes['GET tickets/P-2/ci'] = { pr: 1, state: 'pass' };
  await load(); env.frame(); draws.length = 0;
  env.routes['GET tickets/P-2/ci'] = { pr: 1, state: 'fail' };
  await load(); env.frame();
  assert.deepEqual(draws, ['all']);
});

test('an engine that does not answer says so, goes offline and draws; the saved data stays', async () => {
  const env = makeEnv({ 'GET version': { version: '1' } });
  env.routes['GET tickets?limit=500&offset=0'] = () => new Error('connection refused');
  S.tickets = [T('keep', null, 'done')];
  await load();
  assert.equal(S.live, 'offline');
  assert.match(S.error, /does not answer at http:\/\/engine\.test/);
  assert.equal(S.tickets.length, 1);
  env.routes['GET tickets?limit=500&offset=0'] = { status: 500, json: {} };
  await load();
  assert.match(S.error, /HTTP 500/);
});

test('after an outage the version is read again, and routes the old engine lacked are asked for again', async () => {
  const env = makeEnv(engineRoutes({ tickets, details, extra: { 'GET lessons': { status: 404, json: {} } } }));
  await load();
  const { optional } = await import('../web/core/api.js');
  await optional('lessons');
  assert.ok(missing.has('lessons'));
  env.routes['GET tickets?limit=500&offset=0'] = () => new Error('down');
  await load();
  assert.equal(S.live, 'offline');
  env.routes['GET tickets?limit=500&offset=0'] = tickets;
  env.routes['GET version'] = { version: '2.0.0' };
  await load();
  assert.equal(missing.has('lessons'), false, 'a new version forgets what was missing');
  assert.equal(S.engine.version, '2.0.0');
});

test('a ticket read by two requests keeps the newest request\'s answer, whichever arrives last', async () => {
  const env = makeEnv();
  const first = later(), second = later();
  const queue = [first, second];
  env.routes['GET tickets/X'] = () => queue.shift().p;
  const a = readDetail('X'), b = readDetail('X');
  second.resolve({ id: 'X', entries: ['new'] });
  await b;
  first.resolve({ id: 'X', entries: ['old'] });
  await a;
  assert.deepEqual(S.detail.X.entries, ['new'], 'the older answer arrived last and was dropped');
  // the other order: the older one arrives first, then the newer
  const c1 = later(), c2 = later(), q2 = [c1, c2];
  env.routes['GET tickets/Y'] = () => q2.shift().p;
  const y1 = readDetail('Y'), y2 = readDetail('Y');
  c1.resolve({ id: 'Y', entries: ['old'] }); await y1;
  assert.equal(S.detail.Y, undefined, 'an answer that is not the newest request writes nothing');
  c2.resolve({ id: 'Y', entries: ['new'] }); await y2;
  assert.deepEqual(S.detail.Y.entries, ['new']);
});

test('two loadDetails at once (the route changed during a read) cannot leave an older read of a ticket behind', async () => {
  const env = makeEnv();
  S.tickets = [T('W', null, 'waiting')]; S.outs = [];
  const one = later(), two = later(), q = [one, two];
  env.routes['GET tickets/W'] = () => q.shift().p;
  env.routes['GET tickets/W/ci'] = { status: 404, json: {} };
  const a = loadDetails(), b = loadDetails();
  two.resolve({ id: 'W', entries: [Qe(2)] });
  await b;
  one.resolve({ id: 'W', entries: [Qe(1)] });
  await a;
  assert.equal(S.detail.W.entries[0].round, 2);
});

test('a failed read keeps what was read before, or says why a ticket cannot be shown', async () => {
  const env = makeEnv({ 'GET tickets/OK': { id: 'OK', entries: [1] }, 'GET tickets/GONE': { status: 404, json: {} }, 'GET tickets/BAD': { status: 500, json: {} } });
  await readDetail('OK');
  env.routes['GET tickets/OK'] = { status: 500, json: {} };
  await readDetail('OK');
  assert.deepEqual(S.detail.OK.entries, [1], 'the old read stands');
  await readDetail('GONE'); await readDetail('BAD');
  assert.equal(S.detail.GONE.error, 'Outcome Factory has no ticket with this ID.');
  assert.match(S.detail.BAD.error, /HTTP 500/);
});

test('after a note or an answer a ticket is read again and its why is asked again', async () => {
  const env = makeEnv({ 'GET tickets/N': { id: 'N', entries: ['fresh'] } });
  S.why.N = { text: 'old' }; S.detail.N = { id: 'N', entries: ['stale'] };
  await reread('N');
  assert.equal('N' in S.why, false);
  assert.deepEqual(S.detail.N.entries, ['fresh']);
  void env;
});

test('begin() numbers requests per key; only the newest says it is current', () => {
  const a = begin('k'), b = begin('k'), other = begin('j');
  assert.equal(a(), false); assert.equal(b(), true); assert.equal(other(), true);
});

test('the why of an open ticket is read again when its stage or entries changed, not on every load', async () => {
  const env = makeEnv(engineRoutes({ tickets, details }));
  env.routes['GET tickets/P-2/why'] = { why: 'waits for a slot' };
  env.setRoute({ view: 'outcomes', id: 'P', tab: 'tickets', ticket: 'P-2' }, '#/outcomes/P/tickets/P-2');
  await load();
  assert.deepEqual(S.why['P-2'], { code: 'engine', text: 'waits for a slot' });
  const asked = () => env.calls.filter(c => c.path === 'tickets/P-2/why').length;
  await load();
  assert.equal(asked(), 1, 'the same stage and entries: not asked again');
  env.routes['GET tickets?limit=500&offset=0'] = [tickets[0], tickets[1], T('P-2', 'P', 'running')];
  env.routes['GET tickets/P-2/why'] = { why: 'running now' };
  await load();
  assert.equal(asked(), 2);
  assert.equal(S.why['P-2'], null, 'running now says nothing');
});

test('an open outcome\'s done-when values are read again after a minute, not on every load', async () => {
  const env = makeEnv(engineRoutes({ tickets, details, extra: { 'GET metrics?ticket=P': { v: 1 } } }));
  env.setRoute({ view: 'outcomes', id: 'P' }, '#/outcomes/P');
  await load(); await load();
  const asked = () => env.calls.filter(c => c.path.startsWith('metrics')).length;
  assert.equal(asked(), 1);
  S.metricsAt.P = Date.now() - 61000;
  await load();
  assert.equal(asked(), 2);
});

test('two full reads within a minute make one ci request per ticket, and one after a minute', async () => {
  const env = makeEnv(engineRoutes({ tickets, details, extra: { 'GET tickets/P-1/ci': { pr: 7 } } }));
  env.setRoute({ view: 'graph' }, '#/graph');
  await load(); await load();
  const asked = () => env.calls.filter(c => /^tickets\/P-1\/ci/.test(c.path)).length;
  assert.equal(asked(), 1);
  S.ciAt['P-1'] = Date.now() - 61000;
  await load();
  assert.equal(asked(), 2);
});

test('Home reads no checks; the open ticket does', async () => {
  const env = makeEnv(engineRoutes({ tickets, details, extra: { 'GET tickets/P-1/ci': { pr: 7 } } }));
  env.setRoute({ view: 'home' }, '#/');
  await load(); await load();
  const asked = () => env.calls.filter(c => /\/ci$/.test(c.path)).length;
  assert.equal(asked(), 0);
  env.setRoute({ view: 'ticket', ticket: 'P-1' }, '#/ticket/P-1');
  await load();
  assert.equal(asked(), 1);
});

test('a step event on the stream says why a run waits, and the ticket\'s old why is dropped', () => {
  makeEnv(); S.why.A = { text: 'old' };
  noteStep({ run: 'A#3', state: 'waiting', id: 'x/y/review', output: { error: 'rate limited; retry', retryAt: 99 } });
  assert.deepEqual(S.waitWhy.A, { step: 'review', error: 'rate limited; retry', retryAt: 99 });
  assert.equal('A' in S.why, false);
  noteStep({ run: 'B#1', state: 'running' });
  assert.equal('B' in S.waitWhy, false);
});

test('the connection state changes the bar; the page too when it goes or comes back from offline', () => {
  const env = makeEnv(); const draws = []; onDraw(w => draws.push(w));
  S.r = { view: 'graph' };
  setLive('polling'); env.frame();
  assert.deepEqual(draws, ['bar']);
  draws.length = 0;
  setLive('offline'); env.frame();
  assert.deepEqual(draws, ['all']);
  flush();
});

test('a failed read of a ticket not in the list keeps its error entry', async () => {
  const env = makeEnv(engineRoutes({ tickets, details }));
  env.setRoute({ view: 'ticket', ticket: 'GONE-1' }, '#/ticket/GONE-1');
  await load();
  assert.ok(S.detail['GONE-1']?.error, 'the page can say why');
});

const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };
test('the live stream\'s layout event reads that work stream\'s layout again, and so does the stream coming back after a drop', async () => {
  const sources = [];
  globalThis.EventSource = class { constructor() { this.h = {}; sources.push(this); } addEventListener(t, f) { (this.h[t] ??= []).push(f); } close() {} };
  const layout = { stream: 'w1', cards: { P: { x: 8, y: 8, w: 420, h: 80 } }, frames: {}, notes: {} };
  const env = makeEnv({ 'GET streams/w1/layout': () => structuredClone(layout) });
  S.layouts = { w1: { cards: {}, frames: {}, notes: {} } };
  const reads = () => env.sent('GET', /^streams\/w1\/layout$/).length;
  const live = startLive(new URLSearchParams());
  try {
    sources[0].onopen();
    for (const f of sources[0].h.layout) f({ data: JSON.stringify({ stream: 'w1' }) });
    await settle();
    assert.equal(reads(), 1);
    assert.deepEqual(S.layouts.w1.cards.P, { x: 12, y: 8, w: 630, h: 80 }, 'the layout written elsewhere shows, at the width the page draws');
    sources[0].onerror(); live.connect(); sources[1].onopen(); await settle();
    assert.equal(reads(), 2, 'the stream back after a drop reads it again');
  } finally { live.stop(); delete globalThis.EventSource; }
});

test('replayed config and board events read the work stream again: a new outcome shows and a lifted stop sign goes, with no reload', async () => {
  const sources = [];
  globalThis.EventSource = class { constructor() { this.h = {}; sources.push(this); } addEventListener(t, f) { (this.h[t] ??= []).push(f); } close() {} };
  const lanes = { key: 'repo', lanes: [{ id: 'janitor', values: ['x'], slots: 1 }], pools: [] };
  const before = [T('A', null, 'ready', { lane: 'janitor', signed: true })];
  const after = [T('A', null, 'ready', { lane: 'janitor', signed: false }), T('B', null, 'ready', { lane: 'janitor' })];
  let rows = before, paused = true;
  const env = makeEnv(engineRoutes({ extra: { 'GET tickets?limit=500&offset=0': () => rows, 'GET lanes': lanes, 'GET config': () => ({ paused }) } }));
  env.setRoute({ view: 'graph' }, '#/graph');
  S.config = { paused: true };
  await load();
  assert.deepEqual(S.tickets.map(t => [t.id, !!t.signed]), [['A', true]]);
  const live = startLive(new URLSearchParams());
  try {
    sources[0].onopen();
    rows = after; paused = false; // the engine's config reloaded: a new outcome in the stream, the sign lifted, the pause off
    for (const ev of ['config', 'board']) for (const f of sources[0].h[ev] ?? []) f({ data: JSON.stringify({ change: 12 }) });
    await new Promise(r => setTimeout(r, CALM_MS + 50)); await settle();
    assert.deepEqual(S.tickets.map(t => [t.id, !!t.signed]), [['A', false], ['B', false]], 'the stream view is read again');
    assert.equal(S.config.paused, false, 'the config is read again');
  } finally { live.stop(); delete globalThis.EventSource; }
});

test('a ticket read that answers an error stays an error when the live stream opens, and is read again every 5 seconds', async t => {
  const sources = [];
  globalThis.EventSource = class { constructor() { this.h = {}; sources.push(this); } addEventListener(e, f) { (this.h[e] ??= []).push(f); } close() {} };
  t.mock.timers.enable({ apis: ['setInterval'] });
  const env = makeEnv(engineRoutes({ tickets, details }));
  env.routes['GET tickets?limit=500&offset=0'] = { status: 500, json: {} };
  const live = startLive(new URLSearchParams());
  try {
    await load();
    assert.equal(S.live, 'offline');
    sources[0].onopen(); // the stream opens after the ticket read failed
    assert.equal(S.live, 'offline', 'the page keeps saying the engine answered with an error');
    assert.match(S.error, /HTTP 500/);
    env.routes['GET tickets?limit=500&offset=0'] = tickets;
    const reads = () => env.sent('GET', /^tickets\?limit=500/).length, before = reads();
    t.mock.timers.tick(POLL_MS); await settle();
    assert.equal(reads(), before + 1, 'it tries again in 5 seconds');
    assert.equal(S.live, 'live', 'a read that works ends the error');
    t.mock.timers.tick(POLL_MS); await settle();
    assert.equal(reads(), before + 1, 'with the stream open, no more polling');
  } finally { live.stop(); delete globalThis.EventSource; }
});

test('only the read of the runs fails: the running review stays on the outcome, and the bar says the runs are old; a good read clears it', async () => {
  const ts = [T('R', null, 'running', { job: 'review' }), T('R-1', 'R', 'done')];
  const env = makeEnv(engineRoutes({ tickets: ts, details: {} }));
  env.routes['GET runs?limit=500'] = [{ id: 'R#1', ticket: 'R', state: 'running', started: 1 }];
  S.runs = []; S.runsOld = null;
  await load();
  assert.equal(S.outs.find(o => o.id === 'R').live.length, 1, 'the review shows as running');
  env.routes['GET runs?limit=500'] = () => new Error('connection refused');
  await load();
  assert.equal(S.runs.length, 1, 'the last runs are kept, not drawn as none');
  assert.equal(S.outs.find(o => o.id === 'R').live.length, 1, 'the review still shows as running');
  assert.ok(S.runsOld, 'the page says the runs are old');
  const { liveHtml } = await import('../web/views/status.js');
  assert.match(liveHtml('live', S.lastOk, null, S.runsOld), /Running work is old/);
  env.routes['GET runs?limit=500'] = [];
  await load();
  assert.equal(S.runsOld, null);
  assert.equal(S.runs.length, 0);
});

test('the page makes no request for the local deps file', async () => {
  const seen = [], real = globalThis.fetch;
  globalThis.fetch = u => { seen.push(String(u)); return Promise.resolve({ ok: false }); };
  try { await import('../web/ctl/load.js'); } finally { globalThis.fetch = real; }
  const src = (await import('node:fs')).readFileSync(new URL('../web/ctl/load.js', import.meta.url), 'utf8');
  assert.ok(!/deps\.json/.test(src) && !seen.length);
});
