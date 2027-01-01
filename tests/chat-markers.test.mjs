// The markers the planted chat press clicks: on the cards, in each card header's Chat button and in the chat panel, open and closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAT_MARKERS } from '../web/model/chat-markers.js';
import { chatButtonHtml } from '../web/card/step-head.js';
import { qChatButton } from '../web/views/qchat.js';
import { chatPanelHtml } from '../web/views/chatpanel.js';
import { panelLib } from '../web/chatpanel.js';
import { makeDom } from './helpers/dom.mjs';

// The vendored parts need a document when they load.
const dom0 = makeDom('<main></main>');
globalThis.document = dom0.document; globalThis.window = dom0.window;
const lib = await panelLib();
const panel = closed => chatPanelHtml(lib, 'question', 'Q-1', { messages: [], draft: '', phase: 'idle', error: '', closed });

test('every marker of the shared list is drawn by the chat parts, open and closed', () => {
  const open = panel(false), shut = panel(true);
  const all = `${chatButtonHtml({ id: 'P:1' })}${qChatButton('Q-1', {})}`;
  assert.match(all, /data-chat-open/);
  assert.equal((all.match(/data-chat-open/g) ?? []).length, 2, 'one on each card header');
  assert.match(open, /<textarea[^>]*data-chat-field/);
  assert.match(open, /<button[^>]*data-chat-send/);
  assert.doesNotMatch(open, /data-chat-closed/);
  assert.match(open, /data-chat-version="chat-\d+"/);
  assert.match(shut, /<p[^>]*data-chat-closed/);
  assert.doesNotMatch(shut, /data-chat-field|data-chat-send/);
  assert.match(shut, /data-chat-version=/);
  assert.deepEqual(Object.keys(CHAT_MARKERS), ['proof', 'question', 'open', 'field', 'send', 'closed', 'version']);
});

test('the question card and the proof row carry their id', async () => {
  const { readFileSync } = await import('node:fs');
  const q = readFileSync(new URL('../web/views/question.js', import.meta.url), 'utf8');
  assert.equal((q.match(/<div class="dq[^"]*" data-question="/g) ?? []).length, 3);
  const o = readFileSync(new URL('../web/views/outcome.js', import.meta.url), 'utf8');
  assert.match(o, /class="dw-r"[^>]*data-proof="\$\{esc\(o\.id\)\}:\$\{i \+ 1\}"/);
  const v = readFileSync(new URL('../web/card/view.js', import.meta.url), 'utf8');
  assert.match(v, /data-proof=/);
});
