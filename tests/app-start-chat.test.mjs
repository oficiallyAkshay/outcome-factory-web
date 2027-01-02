// The app's own start registers a chat contract for every kind a chat can open, and a message sent in each chat gets a reply.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app-start.mjs';
import { CONTRACT_KINDS, CONTRACT_ROUTES } from '../web/chat-contracts.js';
import { contractOf, registerContract } from '../web/model/chatpanel.js';
import { configure } from '../web/core/api.js';
import { mountPanel, panelLib } from '../web/chatpanel.js';
import { makeDom } from './helpers/dom.mjs';

await startApp(); // nothing here registers a contract

test('the app start registers every route for each kind a chat can open', () => {
  for (const kind of CONTRACT_KINDS) {
    const c = contractOf(kind, 'X-1');
    assert.ok(c, `${kind} has a contract`);
    for (const route of CONTRACT_ROUTES) assert.equal(typeof c[route], 'function', `${kind} has the ${route} route`);
  }
});

test('a message sent in a proof chat and in a question chat gets a reply from the engine', async () => {
  const sent = [];
  configure({ base: 'http://engine', token: 'made-up', fetch: async (url, init = {}) => {
    sent.push([init.method ?? 'GET', String(url).replace('http://engine', '')]);
    return { ok: true, headers: new Headers(), json: async () => ({ messages: [{ from: 'agent', text: 'Reply for you' }] }) };
  } });
  try {
    for (const kind of CONTRACT_KINDS) assert.equal(await contractOf(kind, 'X-1').send({ text: 'hello' }), 'Reply for you');
    assert.deepEqual(sent, CONTRACT_KINDS.map(k => ['POST', `/api/chats/${k}/X-1`]));
  } finally { configure({ base: undefined, token: undefined, fetch: undefined }); }
});

test('a chat whose contract lacks a route says so in plain words when it opens', async () => {
  const dom = makeDom('<main><div id="p"></div></main>');
  Object.assign(globalThis, { document: dom.document, window: dom.window });
  await panelLib();
  registerContract('half', { history: async () => [] });
  const el = dom.document.getElementById('p');
  mountPanel(el, 'half', 'H-1');
  await new Promise(r => setTimeout(r));
  assert.match(el.innerHTML, /This chat cannot send messages yet/);
  assert.ok(!el.querySelector('textarea'), 'no field to type in');
});
