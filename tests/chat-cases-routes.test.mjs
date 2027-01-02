// Each object kind answers each route, through its own contract, against a fake engine that can answer, stream, stop and fail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTRACT_KINDS } from '../web/chat-contracts.js';
import { startApp } from './helpers/app-start.mjs';
import { contractOf, stateOf, STATES } from '../web/model/chatpanel.js';
import { configure } from '../web/core/api.js';
import { makeDom } from './helpers/dom.mjs';
import { mountPanel, store, presses, panelLib } from '../web/chatpanel.js';
import { registerContract } from '../web/model/chatpanel.js';
import { chatPanelHtml } from '../web/views/chatpanel.js';

await startApp(); // the app's own start registers the chat contracts; no test registers one by hand

const dom0 = makeDom('<main></main>');
globalThis.document = dom0.document; globalThis.window = dom0.window;
const lib = await panelLib();
const wait = () => new Promise(r => setTimeout(r));
const host = () => { const { document } = makeDom('<main><div id="p"></div></main>'); return document.getElementById('p'); };
const m = (from, text, extra = {}) => ({ id: `${from}${text}`, from, text, ...extra });
const chat = o => ({ messages: [], draft: '', phase: 'idle', error: '', closed: false, ...o });
const path = { question: id => `/api/chats/question/${id}`, proof: id => `/api/chats/proof/${id}` };

// A fake engine: records each call, answers by the script it is given.
function engine(script = {}) {
  const calls = [];
  configure({ base: 'http://engine', token: 'made-up', fetch: async (url, init = {}) => {
    const u = String(url).replace('http://engine', ''); calls.push({ u, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (script.fail) return { ok: false, status: 500, headers: new Headers(), json: async () => ({ error: 'engine down' }) };
    if (u.startsWith('/api/chats/') && !init.method) return { ok: true, headers: new Headers(), json: async () => ({ messages: script.history ?? [], acts: [{ id: 'a1', label: 'Go', route: 'POST /api/tickets/T-1/lines/2/check', body: { count: true } }] }) };
    if (u.startsWith('/api/chats/')) return { ok: true, headers: new Headers(), json: async () => ({ messages: [m('agent', 'The answer')] }) };
    if (u === '/api/chat-presses') return { ok: true, headers: new Headers(), json: async () => ({ id: 'P1' }) };
    return { ok: true, headers: new Headers(), json: async () => ({}) };
  } });
  return calls;
}
const off = () => configure({ base: undefined, token: undefined, fetch: undefined });

for (const kind of CONTRACT_KINDS) {
  test(`[object.${kind}.history] reads the chat of its own object`, async () => {
    const calls = engine({ history: [m('owner', 'Hi')] });
    const got = await contractOf(kind, 'X 1').history();
    assert.equal(got.length, 1);
    assert.equal(calls[0].u, path[kind]('X%201')); off();
  });
  test(`[object.${kind}.send] posts the text and returns the agent's reply`, async () => {
    const calls = engine();
    assert.equal(await contractOf(kind, 'X').send({ text: 'ask' }), 'The answer');
    assert.deepEqual([calls[0].method, calls[0].body], ['POST', { text: 'ask' }]); off();
  });
  test(`[object.${kind}.act] runs the route the engine names for the action`, async () => {
    const calls = engine();
    await contractOf(kind, 'X').act({ id: 'a1' });
    assert.deepEqual([calls[1].u, calls[1].method, calls[1].body], ['/api/tickets/T-1/lines/2/check', 'POST', { count: true }]);
    await assert.rejects(contractOf(kind, 'X').act({ id: 'nope' }), /no such action/); off();
  });
  test(`[object.${kind}.press] starts and ends the press at the engine's press routes`, async () => {
    const calls = engine();
    const c = contractOf(kind, 'X');
    await c.press({ event: 'start', version: 'v1' }); await c.press({ event: 'end', ready: true });
    assert.deepEqual(calls.map(x => x.u), ['/api/chat-presses', '/api/chat-presses/P1/end']);
    assert.deepEqual([calls[0].body.kind, calls[0].body.id, calls[0].body.place, calls[1].body], [kind, 'X', 'needs', { outcome: 'ready' }]); off();
  });
  test(`[object.${kind}.send] a failing engine is an error the panel can show`, async () => {
    engine({ fail: true });
    await assert.rejects(contractOf(kind, 'X').send({ text: 'ask' }), /engine down/); off();
  });
}

const stateCases = {
  never: chat(), before: chat({ messages: [m('owner', 'Hi'), m('agent', 'Hello')] }), reading: chat({ phase: 'reading', messages: [m('owner', 'Hi')] }),
  replying: chat({ phase: 'replying', messages: [m('owner', 'Hi'), m('agent', 'Par')] }), failed: chat({ phase: 'failed', error: 'No engine', messages: [m('owner', 'Hi')] }),
  'action-wait': chat({ messages: [m('agent', 'Shall I?', { action: { id: 'a1', label: 'File it' } })] }),
  'action-done': chat({ messages: [m('agent', 'Filed', { action: { id: 'a1', label: 'File it', done: true } })] }), closed: chat({ closed: true, messages: [m('agent', 'Bye')] }),
};
for (const state of STATES) test(`[state.${state}] is read from the chat and drawn`, () => {
  assert.equal(stateOf(stateCases[state]), state);
  assert.match(chatPanelHtml(lib, 'sample', 'S', stateCases[state]), new RegExp(`data-state="${state}"`));
});

const send = async (el, text) => { el.querySelector('textarea').value = text; el.oninput?.({ target: el.querySelector('textarea') }); el.onsubmit({ preventDefault() {} }); await wait(); };

test('[flow.answer] a question is sent and the reply shows', async () => {
  registerContract('f-answer', { history: async () => [], send: async () => 'Reply text' });
  const el = host(); mountPanel(el, 'f-answer', 'A'); await wait();
  await send(el, 'ask'); await wait();
  assert.match(el.innerHTML, /Reply text/); assert.equal(stateOf(store.get('f-answer', 'A')), 'before');
});

test('[flow.stream-slow] a slow reply shows part by part', async () => {
  let go; const gate = () => new Promise(r => { go = r; });
  registerContract('f-slow', { history: async () => [], send: async () => (async function* () { yield [{ type: 'text', text: 'One' }]; await gate(); yield [{ type: 'text', text: 'One two' }]; })() });
  const el = host(); mountPanel(el, 'f-slow', 'S'); await wait();
  await send(el, 'ask'); await wait();
  assert.match(el.innerHTML, /One/); assert.equal(el.querySelector('section').dataset.state, 'replying');
  go(); await wait(); await wait(); assert.match(el.innerHTML, /One two/);
});

test('[flow.stop-halfway] Stop keeps the part that came', async () => {
  let go; const gate = () => new Promise(r => { go = r; });
  registerContract('f-stop', { history: async () => [], send: async ({ signal }) => (async function* () { yield [{ type: 'text', text: 'Half' }]; await gate(); if (signal.aborted) return; yield [{ type: 'text', text: 'Half and rest' }]; })() });
  const el = host(); mountPanel(el, 'f-stop', 'S'); await wait();
  await send(el, 'ask'); await wait();
  await el.onclick({ target: el.querySelector('[data-cp-stop]') }); go(); await wait(); await wait();
  assert.notEqual(el.querySelector('section').dataset.state, 'replying');
  assert.match(el.innerHTML, /Half/); assert.doesNotMatch(el.innerHTML, /rest/);
});

test('[flow.fail-retry] a failed send keeps the text and Try again sends it', async () => {
  let n = 0;
  registerContract('f-fail', { history: async () => [], send: async () => { if (n++ === 0) throw new Error('engine down'); return 'Back again'; } });
  const el = host(); mountPanel(el, 'f-fail', 'S'); await wait();
  await send(el, 'my words');
  assert.equal(el.querySelector('section').dataset.state, 'failed'); assert.match(el.querySelector('textarea').textContent, /my words/);
  await el.onclick({ target: el.querySelector('[data-cp-retry]') }); assert.match(el.innerHTML, /Back again/);
});

test('[flow.switch-object] a reply on its way stays with its own object', async () => {
  let release;
  registerContract('f-sw', id => ({ history: async () => [], send: () => new Promise(r => { release = () => r('Reply for ' + id); }) }));
  const el = host(); let stop = mountPanel(el, 'f-sw', 'A'); await wait();
  await send(el, 'ask A'); stop(); stop = mountPanel(el, 'f-sw', 'B'); await wait();
  release(); await wait(); await wait();
  assert.doesNotMatch(el.innerHTML, /Reply for A/); assert.equal(store.get('f-sw', 'B').messages.length, 0);
  stop(); mountPanel(el, 'f-sw', 'A'); await wait(); assert.match(el.innerHTML, /Reply for A/);
});

test('[flow.press-log] opening the panel logs a start and an end with the version', async () => {
  const sent = [];
  registerContract('f-press', { history: async () => [], send: async () => '', press: async b => { sent.push(b.event); } });
  const el = host(); mountPanel(el, 'f-press', 'P'); await wait(); await wait();
  const p = presses.list().filter(x => x.kind === 'f-press').at(-1);
  assert.ok(p.start && p.end); assert.deepEqual(sent, ['start', 'end']);
});

test('Enter sends the message and Shift+Enter does not', async () => {
  const sent = [];
  registerContract('f-enter', { history: async () => [], send: async ({ text }) => { sent.push(text); return 'ok'; } });
  const el = host(); mountPanel(el, 'f-enter', 'E'); await wait();
  const box = el.querySelector('textarea'); box.value = 'line'; el.oninput?.({ target: box });
  el.onkeydown({ key: 'Enter', shiftKey: true, target: box, preventDefault() {} }); await wait();
  assert.deepEqual(sent, []);
  el.onkeydown({ key: 'Enter', shiftKey: false, target: box, preventDefault() {} }); await wait();
  assert.deepEqual(sent, ['line']);
});
