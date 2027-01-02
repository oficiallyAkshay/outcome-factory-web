import test from 'node:test';
import assert from 'node:assert/strict';
import { get, post, optional, allTickets, missing, noteEngine, configure, streamUrl, plannerStream, fail, writeErr, currentFetch, useFetch } from '../web/core/api.js';
import { makeEnv } from './fe-env.mjs';

test('get reads JSON; a failed read is an error with its status; post sends JSON and carries the engine error, code and details', async () => {
  const env = makeEnv({ 'GET stats': { slots: 2 }, 'GET boom': { status: 500, json: {} }, 'POST answer': { status: 409, json: { error: 'no question in that round', code: 'answer_conflict', details: { answer: 1 } } }, 'PUT lanes': { ok: true } });
  assert.deepEqual(await get('stats'), { slots: 2 });
  await assert.rejects(get('boom'), e => e.status === 500 && /boom: HTTP 500/.test(e.message));
  await assert.rejects(post('answer', { choice: 'x' }), e => e.status === 409 && e.code === 'answer_conflict' && e.details.answer === 1 && /no question/.test(e.message));
  assert.deepEqual(await post('lanes', { a: 1 }, 'PUT'), { ok: true });
  assert.deepEqual(env.calls.at(-1), { method: 'PUT', path: 'lanes', body: { a: 1 } });
});

test('a route the engine lacks answers null and is not asked again; a real failure still throws', async () => {
  const env = makeEnv({ 'GET lessons': { status: 405, json: {} }, 'GET other': { status: 500, json: {} } });
  assert.equal(await optional('lessons'), null);
  assert.equal(await optional('lessons?x=1'), null);
  assert.equal(env.calls.length, 1, 'the second ask never left the page');
  assert.ok(missing.has('lessons'));
  await assert.rejects(optional('other'), /HTTP 500/);
  assert.equal(missing.has('other'), false);
});

test('a 404 on one ticket\'s own read is a ticket that does not exist, not a missing route; a 405 there still is', async () => {
  makeEnv({ 'GET tickets/GONE-1/why': { status: 404, json: { error: 'not found' } }, 'GET tickets/OF-1/ci': { status: 405, json: {} } });
  assert.equal(await optional('tickets/GONE-1/why'), null);
  assert.equal(missing.size, 0, 'no "routes missing" pill for an old ticket link');
  assert.equal(await optional('tickets/OF-1/ci'), null);
  assert.deepEqual([...missing], ['tickets/OF-1/ci']);
});

test('the demo marks no route missing: an unknown ticket link and the reads every page makes', async () => {
  const before = currentFetch();
  try {
    makeEnv();
    (await import('../web/demo.js')).installDemo();
    const ts = await get('tickets');
    for (const p of ['lanes', 'cells', 'questions?state=open&limit=1000', 'lessons', 'config', 'integrations', 'roles', 'waiting', 'tickets/NOPE-1/why', 'tickets/NOPE-1/ci']) await optional(p);
    for (const t of ts) { await optional(`tickets/${t.id}/why`); await optional(`tickets/${t.id}/ci`); }
    assert.deepEqual([...missing], []);
    assert.ok((await get('questions?state=open&limit=1000')).some(q => q.ticket === 'OF-46' && q.round === 2), 'the demo lists its open questions');
  } finally { useFetch(before); }
});

test('what was missing is asked again once the engine\'s version changes (an upgrade may bring the route)', async () => {
  const env = makeEnv({ 'GET lessons': { status: 404, json: {} } });
  assert.equal(noteEngine({ version: '1.0.0' }), false, 'the first version read changes nothing');
  await optional('lessons');
  assert.ok(missing.has('lessons'));
  assert.equal(noteEngine({ version: '1.0.0' }), false);
  assert.ok(missing.has('lessons'), 'the same version keeps it');
  assert.equal(noteEngine({ version: '1.1.0' }), true);
  assert.equal(missing.size, 0);
  env.routes['GET lessons'] = [{ id: 'L1' }];
  assert.deepEqual(await optional('lessons'), [{ id: 'L1' }]);
  assert.equal(noteEngine(null), true, 'an engine older than the version route is a change too');
});

test('allTickets reads pages of 500 until one is short', async () => {
  const env = makeEnv({ 'GET tickets?limit=500&offset=0': Array.from({ length: 500 }, (_, i) => ({ id: `T${i}` })), 'GET tickets?limit=500&offset=500': [{ id: 'last' }] });
  const all = await allTickets();
  assert.equal(all.length, 501);
  assert.deepEqual(env.calls.slice(0, 2).map(c => c.path), ['tickets?limit=500&offset=0', 'tickets?limit=500&offset=500'], 'the first page alone, then the next pages together');
  makeEnv({ 'GET tickets?limit=500&offset=0': [] });
  assert.deepEqual(await allTickets(), []);
});

test('allTickets marks a list the 20,000 cap cut, and no other', async () => {
  const routes = {};
  for (let off = 0; off < 20000; off += 500) routes[`GET tickets?limit=500&offset=${off}`] = Array.from({ length: 500 }, (_, i) => ({ id: `T${off + i}` }));
  makeEnv(routes);
  const cut = await allTickets();
  assert.equal(cut.length, 20000);
  assert.equal(cut.cut, true, 'a full last page at the cap is a cut list');
  makeEnv({ 'GET tickets?limit=500&offset=0': [{ id: 'a' }] });
  assert.equal((await allTickets()).cut, false);
});

test('the token goes in the header of a call and in the stream address, and is left out when there is none', async () => {
  let seen;
  configure({ base: 'http://e', token: 'secret', fetch: async (url, init) => { seen = { url, init }; return { ok: true, status: 200, json: async () => ({}) }; } });
  await get('x'); assert.equal(seen.init.headers.authorization, 'Bearer secret'); assert.equal(seen.url, 'http://e/api/x');
  await post('y', {}); assert.equal(seen.init.headers.authorization, 'Bearer secret');
  await plannerStream({ messages: [] }); assert.equal(seen.url, 'http://e/api/planner/stream');
  assert.equal(streamUrl(), 'http://e/api/stream?token=secret');
  configure({ token: '' });
  await get('x'); assert.equal(seen.init.headers.authorization, undefined);
  assert.equal(streamUrl(), 'http://e/api/stream');
});

test('errors read one way: "Could not <verb>: <reason>."; a 401 says a token is needed', () => {
  assert.equal(fail('save', new Error('web is in lane A.')), 'Could not save: web is in lane A.');
  assert.equal(writeErr(Object.assign(new Error('x'), { status: 401 })), 'Could not send: Outcome Factory needs a token for writes.');
  assert.equal(writeErr(Object.assign(new Error('only the owner answers a question: this token opens no owner route'), { status: 401, code: 'owner_only' })),
    'Could not send: only the owner answers a question: this token opens no owner route.');
  assert.equal(writeErr(new Error('down')), 'Could not send: down.');
});

test('after an engine restart a page the engine served reads the new token from it and sends the call again; the app\'s page never does', async () => {
  const doc = globalThis.document, loc = globalThis.location, calls = [];
  globalThis.document = { querySelector: s => (s === 'meta[name="of-token"]' ? { content: 'old' } : null) };
  globalThis.location = { pathname: '/', search: '' };
  const page = '<html><head><meta name="of-token" content="new"></head></html>';
  configure({ base: '', token: undefined, fetch: async (url, init = {}) => {
    calls.push([url, init.headers?.authorization ?? null]);
    if (url === '/') return { ok: true, status: 200, text: async () => page };
    const ok = init.headers?.authorization === 'Bearer new';
    return { ok, status: ok ? 200 : 401, json: async () => (ok ? { slots: 2 } : { error: 'token missing or wrong' }) };
  } });
  try {
    assert.deepEqual(await get('stats'), { slots: 2 });
    assert.deepEqual(calls, [['/api/stats', 'Bearer old'], ['/', null], ['/api/stats', 'Bearer new']], 'one read of the page, then the call again with its token');
    assert.deepEqual(await post('lanes', { a: 1 }, 'PUT'), { slots: 2 });
    assert.equal(calls.length, 4, 'the new token is kept: no second read of the page');
    globalThis.document = { querySelector: () => null }; // the Mac app's page: no token tag, the app adds the token
    configure({ token: undefined });
    await assert.rejects(get('stats'), e => e.status === 401);
    assert.equal(calls.filter(([u]) => u === '/').length, 1, 'the app\'s page never reads a page for a token');
  } finally { globalThis.document = doc; globalThis.location = loc; makeEnv(); }
});

test('after an engine restart, calls that get 401 at once all go again with the new token, not only the first to read it', async () => {
  const doc = globalThis.document, loc = globalThis.location;
  globalThis.document = { querySelector: s => (s === 'meta[name="of-token"]' ? { content: 'old' } : null) };
  globalThis.location = { pathname: '/', search: '' };
  const page = '<html><head><meta name="of-token" content="new"></head></html>';
  configure({ base: '', token: undefined, fetch: async (url, init = {}) => {
    await new Promise(r => setTimeout(r, url === '/' ? 5 : 1));
    if (url === '/') return { ok: true, status: 200, text: async () => page };
    const ok = init.headers?.authorization === 'Bearer new';
    return { ok, status: ok ? 200 : 401, json: async () => (ok ? { done: url } : { error: 'token missing or wrong' }) };
  } });
  try {
    const [a, b] = await Promise.all([get('stats'), post('streams/w/layout/frames/f', null, 'DELETE')]);
    assert.deepEqual([a, b], [{ done: '/api/stats' }, { done: '/api/streams/w/layout/frames/f' }]);
  } finally { globalThis.document = doc; globalThis.location = loc; makeEnv(); }
});
