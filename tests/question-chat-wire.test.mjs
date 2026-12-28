// The wire between the engine's question chat (JSON, { id, from, text, status }) and the vendored chat (AI SDK messages, a UI message stream).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uiMessages, failedOf, questionFetch } from '../web/qchat-wire.js';

const engine = [{ id: 'c1', from: 'owner', text: 'Why blue?', status: 'sent' }, { id: 'c1:reply', from: 'agent', text: 'Option 1 says so.' }, { id: 'c2', from: 'owner', text: 'And green?', status: 'failed' }];

test('the engine\'s messages become AI SDK messages with parts, so the chat draws them', () => {
  const ui = uiMessages(engine);
  assert.deepEqual(ui.map(m => m.role), ['user', 'assistant', 'user']);
  assert.ok(ui.every(m => Array.isArray(m.parts) && m.parts[0].type === 'text'));
  assert.equal(ui[1].parts[0].text, 'Option 1 says so.');
  assert.deepEqual(uiMessages(undefined), []);
});

test('only a failed last owner message is offered again', () => {
  assert.equal(failedOf(engine).id, 'c2');
  assert.equal(failedOf(engine.slice(0, 2)), null);
  assert.equal(failedOf([...engine, { id: 'c3', from: 'owner', text: 'Again', status: 'sent' }]), null);
});

const post = (messages, trigger = 'submit-message') => ({ method: 'POST', body: JSON.stringify({ messages, trigger }) });
const user = text => ({ role: 'user', parts: [{ type: 'text', text }] });

test('a send reaches the engine as { text } and its reply comes back as a UI message stream', async () => {
  const sent = [];
  const f = questionFetch(async (url, init) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ messages: engine.slice(0, 2) }), { status: 200 }); });
  const r = await f('http://e/api/questions/A-1/chat', post([user('Why blue?')]));
  assert.deepEqual(sent, [{ text: 'Why blue?' }]);
  assert.equal(r.headers.get('x-vercel-ai-ui-message-stream'), 'v1');
  const body = await r.text();
  assert.match(body, /"type":"text-delta"[^\n]*Option 1 says so\./);
  assert.match(body, /data: \[DONE\]/);
});

test('a failed reply keeps the engine\'s words, and Try again sends the failed message again by its id', async () => {
  const sent = [];
  let n = 0;
  const f = questionFetch(async (url, init) => {
    sent.push(JSON.parse(init.body));
    return n++ === 0 ? new Response(JSON.stringify({ error: 'the reply failed: send the message again', id: 'c9' }), { status: 502 })
      : new Response(JSON.stringify({ messages: [{ id: 'c9:reply', from: 'agent', text: 'Here.' }] }), { status: 200 });
  });
  const bad = await f('u', post([user('Hi')]));
  assert.equal(bad.status, 502);
  assert.match(await bad.text(), /send the message again/);
  const ok = await f('u', post([user('Hi')], 'regenerate-message'));
  assert.deepEqual(sent, [{ text: 'Hi' }, { retry: 'c9' }]);
  assert.match(await ok.text(), /Here\./);
});

test('a failed message from the history is the one a first Try again sends', async () => {
  const sent = [];
  const f = questionFetch(async (u, init) => { sent.push(JSON.parse(init.body)); return new Response('{"messages":[]}', { status: 200 }); }, { failed: 'c2' });
  await f('u', post([user('And green?')], 'regenerate-message'));
  assert.deepEqual(sent, [{ retry: 'c2' }]);
});

test('a read goes through untouched', async () => {
  const f = questionFetch(async (u, init) => ({ seen: [u, init?.method] }));
  assert.deepEqual(await f('http://e/chat', { method: 'GET' }), { seen: ['http://e/chat', 'GET'] });
});

test('a lost connection says so in plain words, and Try again sends the message the engine kept, not a second copy', async () => {
  const calls = [];
  let n = 0;
  const f = questionFetch(async (url, init = {}) => {
    calls.push([init.method ?? 'GET', init.body ? JSON.parse(init.body) : null]);
    if (init.method === 'POST' && n++ === 0) throw new TypeError('Load failed'); // the engine restarted while the reply was on its way
    if (!init.method || init.method === 'GET') return new Response(JSON.stringify({ messages: [{ id: 'c1', from: 'owner', text: 'Hi', status: 'waiting' }] }), { status: 200 });
    return new Response(JSON.stringify({ messages: [{ id: 'c1:reply', from: 'agent', text: 'Here.' }] }), { status: 200 });
  });
  const bad = await f('u', post([user('Hi')]));
  assert.equal(bad.status, 503);
  const words = (await bad.json()).error;
  assert.match(words, /connection to the engine was lost/i);
  assert.doesNotMatch(words, /Load failed/);
  const ok = await f('u', post([user('Hi')], 'regenerate-message'));
  assert.deepEqual(calls.filter(c => c[0] === 'POST').map(c => c[1]), [{ text: 'Hi' }, { retry: 'c1' }], 'the second send names the kept message');
  assert.match(await ok.text(), /Here\./);
});

test('a lost connection before the engine kept the message sends the text again', async () => {
  const bodies = [];
  let n = 0;
  const f = questionFetch(async (url, init = {}) => {
    if (init.method === 'POST') { bodies.push(JSON.parse(init.body)); if (n++ === 0) throw new TypeError('Failed to fetch'); return new Response('{"messages":[]}', { status: 200 }); }
    return new Response(JSON.stringify({ messages: [] }), { status: 200 });
  });
  assert.equal((await f('u', post([user('Hi')]))).status, 503);
  await f('u', post([user('Hi')], 'regenerate-message'));
  assert.deepEqual(bodies, [{ text: 'Hi' }, { text: 'Hi' }]);
});
