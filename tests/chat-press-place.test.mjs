// The place a chat press records: mac inside the desktop app, else graph for a box in the graph, else needs for the Needs page.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { needsHtml } from '../web/views/question.js';
import { startApp } from './helpers/app-start.mjs';

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
await startApp({ dom }); // the app's own start registers the chat contracts and binds its listeners here; no test registers one by hand
dispatcher.install(dom.document);
const { openChat, closeChat } = await import('../web/ctl/qchat.js');
const realST = globalThis.setTimeout;
afterEach(() => new Promise(r => realST(r, 20)));

const ask = () => ({ t: { id: 'OF-7', title: 'Pick a way' }, q: { round: 1, body: { text: 'Which way?', choices: ['One', 'Two'] } }, at: 1 });
const setup = () => {
  const env = makeEnv(engineRoutes({ tickets: [T('OF-7', null, 'waiting', {})], extra: { 'GET tickets/OF-7': { id: 'OF-7', entries: [Qe(1)] }, 'GET chats/question/OF-7': { messages: [], acts: [] }, 'POST chat-presses': { id: 'P1' }, 'POST chat-presses/P1/end': {} } }));
  env.setRoute({ view: 'needs', ticket: 'OF-7' }, '#/needs/OF-7');
  S.detail['OF-7'] = { id: 'OF-7', entries: [Qe(1)] };
  return env;
};
const placeOf = async (env, html) => {
  dom.document.querySelector('main').innerHTML = html;
  assert.ok(openChat('OF-7'));
  await new Promise(r => realST(r, 30));
  const place = env.sent('POST', /chat-presses$/).at(-1)?.body.place;
  closeChat({ focus: false });
  await new Promise(r => realST(r, 30));
  return place;
};
const page = () => needsHtml([ask()], { sel: 'OF-7', detail: { 'OF-7': { entries: [] } }, pick: [], draft: '', chat: () => ({ open: false, has: false }) });
const inGraph = () => `<div class="qnode"><button data-act="qchat:toggle" data-id="OF-7"></button></div>`;

test('a press from the Needs page sends place needs', async () => {
  assert.equal(await placeOf(setup(), page()), 'needs');
});
test('a press from a question in the graph sends place graph', async () => {
  assert.equal(await placeOf(setup(), inGraph()), 'graph');
});
test('a press inside the desktop app sends place mac', async () => {
  globalThis.webkit = { messageHandlers: { of: { postMessage() {} } } };
  try { assert.equal(await placeOf(setup(), inGraph()), 'mac'); } finally { delete globalThis.webkit; }
});
