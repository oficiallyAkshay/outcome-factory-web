// A question's chat: the Chat button in the header, the same joined panel, and the answer locked while it is open. Views on strings, the
// controller on the test DOM with the real keys, answer and attach controllers; the engine is a fake.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { needsHtml, askNodeHtml, choicesHtml } from '../web/views/question.js';
import { LOCK_WORDS } from '../web/views/qchat.js';
import { chatOf } from '../web/draw.js';
import { startApp } from './helpers/app-start.mjs';
import { presses } from '../web/chatpanel.js';


const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
await startApp({ dom }); // the app's own start registers the chat contracts and binds its listeners here; no test registers one by hand
dispatcher.install(dom.document);
await import('../web/ctl/keys.js');
await import('../web/ctl/answer.js');
await import('../web/ctl/attach.js');
const { openChat, closeChat } = await import('../web/ctl/qchat.js');
const realST = globalThis.setTimeout;
afterEach(() => new Promise(r => realST(r, 20)));

const ask = () => ({ t: { id: 'OF-7', title: 'Pick a way' }, q: { round: 1, body: { text: 'Which way?', choices: ['One', 'Two'] } }, at: 1 });
const detail = { 'OF-7': { entries: [] } };
const page = (chat, extra = {}) => needsHtml([ask()], { sel: 'OF-7', detail, pick: [], draft: '', chat, ...extra });
const box = chat => askNodeHtml(ask(), { pick: [], draft: '', chat });
const OPEN = () => ({ open: true, has: false }), SHUT = () => ({ open: false, has: false });

test('the same Chat button stands in the header of the page and of the box; the old button and its pane are gone', () => {
  for (const html of [page(SHUT), box(SHUT)]) {
    assert.match(html, /<div class="id">[\s\S]*<button[^>]*class="lc-chatb"[^>]*data-act="qchat:toggle" data-id="OF-7"/);
    assert.doesNotMatch(html, /Chat about this question|data-qchat|data-chat-kind/);
  }
  assert.match(page(OPEN), /class="lc-chatb on"/);
});

test('while the chat is open the options are plain, the tools are gone and the words stand in their place', () => {
  for (const html of [page(OPEN), box(OPEN)]) {
    assert.match(html, new RegExp(`<p class="qlock" role="status">${LOCK_WORDS}</p>`));
    assert.doesNotMatch(html, /type="submit"|<textarea|data-act="(pick|gpick|mpick|gnote|attmenu|voice)/);
    assert.match(html, /role="radio"[^>]*disabled/, 'the options stay on the page, readable');
    assert.match(html, /One[\s\S]*Two/);
  }
  assert.match(page(SHUT), /type="submit"/); assert.match(page(SHUT), /<textarea/);
  const many = choicesHtml({ round: 1, body: { text: 'q', choices: ['One', 'Two'], multi: true } }, 'OF-7', { pick: [], lock: true });
  assert.doesNotMatch(many, /data-act="mpick/);
});

test('an answered question shows the button, for its chat to read', () => {
  const html = needsHtml([], { sel: 'OF-7', detail, answered: [{ id: 'OF-7', title: 'Pick a way', question: 'Which?', text: 'One', outcome: 'P' }], chat: SHUT });
  assert.match(html, /data-act="qchat:toggle" data-id="OF-7"/);
});

const KEYS = [...'123456789jkqgrcn?/0'.split('').map(key => ({ key })), { key: 'Enter' }, { key: 'Escape' }, { key: 'Enter', metaKey: true }, { key: 'Enter', ctrlKey: true }];
test('with the chat open no way to answer works, by mouse or key, and the pick and the note stay as they were', async () => {
  const env = makeEnv(engineRoutes({ tickets: [T('OF-7', null, 'waiting', {})], extra: { 'GET tickets/OF-7': { id: 'OF-7', entries: [Qe(1)] }, 'GET chats/question/OF-7': { messages: [], acts: [] }, 'POST chat-presses': { id: 'P1' }, 'POST chat-presses/P1/end': {} } }));
  env.setRoute({ view: 'needs', ticket: 'OF-7' }, '#/needs/OF-7');
  S.pick['OF-7'] = 'A'; S.draft['OF-7'] = 'my note'; S.detail['OF-7'] = { id: 'OF-7', entries: [Qe(1)] };
  dom.document.querySelector('main').innerHTML = page(SHUT, { pick: 'One', draft: 'my note', note: true }); // the page as drawn before the chat opens
  const answerBox = dom.document.querySelector('form[data-act="answer"]');
  assert.ok(answerBox, 'an answer form to try');
  dom.document.querySelector('[data-act="qchat:toggle"]').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(S.qchat?.id, 'OF-7'); assert.ok(chatOf('OF-7').open);
  const panel = dom.document.getElementById('qchat'); assert.ok(panel, 'the one chat panel is joined');
  // the press: a start and an end reach the engine's press route
  await new Promise(r => realST(r, 30));
  const start = env.sent('POST', /chat-presses$/), end = env.sent('POST', /chat-presses\/P1\/end$/);
  assert.deepEqual([start.length, end.length, start[0]?.body.kind, start[0]?.body.id], [1, 1, 'question', 'OF-7'], 'the start and the end of the press reach the engine');
  assert.equal(presses.list().filter(p => p.kind === 'question' && p.id === 'OF-7').length >= 1, true);
  const before = [JSON.stringify(S.pick), JSON.stringify(S.draft), JSON.stringify(S.r), env.calls.length];
  const state = () => [JSON.stringify(S.pick), JSON.stringify(S.draft), JSON.stringify(S.r), env.calls.length];
  const field = answerBox.querySelector('textarea') ?? dom.document.createElement('textarea');
  const targets = [...answerBox.querySelectorAll('.op, button, a'), answerBox, field];
  const W = dom.window;
  for (const t of targets) for (const type of ['click', 'pointerdown']) t.dispatchEvent(new W.MouseEvent(type, { bubbles: true, cancelable: true }));
  answerBox.dispatchEvent(new W.Event('submit', { bubbles: true, cancelable: true }));
  for (const t of [dom.document.body, field, answerBox]) for (const k of KEYS) {
    const e = new W.KeyboardEvent('keydown', { ...k, bubbles: true, cancelable: true });
    t.dispatchEvent(e);
  }
  for (const type of ['paste', 'drop']) field.dispatchEvent(new W.Event(type, { bubbles: true, cancelable: true }));
  assert.deepEqual(state(), before, 'no answer, pick, note, route or request changed');
  assert.equal(env.sent('POST', /answer/).length, 0, 'nothing was sent as an answer');
  // The chat closes: the pick and the note are as they were, and the answer can be sent.
  closeChat();
  assert.equal(S.qchat, null); assert.equal(dom.document.getElementById('qchat'), null);
  assert.deepEqual([JSON.stringify(S.pick), JSON.stringify(S.draft)], before.slice(0, 2));
  assert.match(page(chatOf), /type="submit"/, 'the tools are back');
  const { submitAnswer } = await import('../web/ctl/answer.js');
  await submitAnswer('OF-7', 'my note', { where: 'page' }).catch(() => {});
  assert.ok(env.sent('POST', /tickets\/OF-7\/answer/).length >= 1, 'the answer is sent once the chat is closed');
});

test('the old question chat code is gone and the chat and press routes of the engine are used', () => {
  const src = f => readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');
  assert.doesNotMatch(src('chat.js'), /data-qchat|questionChatRoute|questionPressRoute|setQChat|QUESTION_WORDS|questionFetch/);
  assert.match(src('chat-contracts.js'), /\/api\/chats\/\$\{kind\}\/\$\{encodeURIComponent\(id\)\}/);
  assert.match(src('chat-contracts.js'), /\/api\/chat-presses/);
});
