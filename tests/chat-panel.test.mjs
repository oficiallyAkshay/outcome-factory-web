// The one chat panel: it mounts from a contract alone, draws every state, keeps a reply with its own object, keeps the text when a send
// fails, and records the start and end of each press.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mountPanel, presses, store, panelLib } from '../web/chatpanel.js';
import { registerContract, stateOf, STATES, PANEL_VERSION } from '../web/model/chatpanel.js';
import { chatPanelHtml } from '../web/views/chatpanel.js';
import { registerContracts } from '../web/chat-contracts.js';
import { configure } from '../web/core/api.js';
import { makeDom } from './helpers/dom.mjs';

// The panel draws with the vendored AI SDK and AI Elements parts, which need a document when they load.
const dom0 = makeDom('<main></main>');
globalThis.document = dom0.document; globalThis.window = dom0.window;
// React's renderer keeps a message port open, which would hold the test process; its ports are let go of once they are set up.
const Channel = globalThis.MessageChannel;
globalThis.MessageChannel = class extends Channel {
  constructor() { super(); for (const p of [this.port1, this.port2]) { let h = null; Object.defineProperty(p, 'onmessage', { configurable: true, get: () => h, set(f) { h = f; p.on('message', data => f({ data })); p.unref(); } }); } }
};
const lib = await panelLib();
const wait = () => new Promise(r => setTimeout(r));
const sample = (over = {}) => ({ history: async () => [], send: async () => 'ok', act: async () => {}, ...over });
const host = () => { const { document } = makeDom('<main><div id="p"></div></main>'); return { document, el: document.getElementById('p') }; };
const chat = o => ({ messages: [], draft: '', phase: 'idle', error: '', closed: false, ...o });
const m = (from, text, extra = {}) => ({ id: `${from}${text}`, from, text, ...extra });

test('the panel mounts for a proof, a question and the sample object from a contract alone', async () => {
  const calls = [];
  configure({ base: 'http://engine', token: 'made-up', fetch: async url => { calls.push(String(url)); return { ok: true, json: async () => ({ messages: [] }) }; } });
  registerContracts();
  registerContract('sample', sample());
  for (const [kind, id] of [['proof', 'P-1'], ['question', 'Q-1'], ['sample', 'S-1']]) {
    const { el } = host();
    const off = mountPanel(el, kind, id);
    await wait();
    assert.match(el.innerHTML, new RegExp(`data-cp-kind="${kind}" data-cp-id="${id}"`));
    assert.ok(el.querySelector('textarea'), `${kind} has a field`);
    off();
  }
  assert.ok(calls.some(u => u.endsWith('/api/proofs/P-1/chat')) && calls.some(u => u.endsWith('/api/questions/Q-1/chat')));
  configure({ base: undefined, token: undefined, fetch: undefined });
});

test('each of the eight states is drawn', () => {
  const cases = {
    never: [chat(), /Nothing asked yet/],
    before: [chat({ messages: [m('owner', 'Hi'), m('agent', 'Hello')] }), /Hello/],
    reading: [chat({ phase: 'reading', messages: [m('owner', 'Hi')] }), /Reading/],
    replying: [chat({ phase: 'replying', messages: [m('owner', 'Hi'), m('agent', 'Par')] }), /aria-label="Stop"[^>]*data-cp-stop/],
    failed: [chat({ phase: 'failed', error: 'No engine', messages: [m('owner', 'Hi')] }), /data-cp-retry[^>]*>Try again/],
    'action-wait': [chat({ messages: [m('agent', 'Shall I?', { action: { id: 'a1', label: 'File it' } })] }), /data-cp-act="a1"[^>]*>File it/],
    'action-done': [chat({ messages: [m('agent', 'Filed', { action: { id: 'a1', label: 'File it', done: true } })] }), /class="cp-done /],
    closed: [chat({ closed: true, messages: [m('agent', 'Bye')] }), /Closed\. The chat stays here to read/],
  };
  assert.deepEqual(Object.keys(cases), STATES);
  for (const [state, [c, re]] of Object.entries(cases)) {
    assert.equal(stateOf(c), state);
    const html = chatPanelHtml(lib, 'sample', 'S-1', c);
    assert.match(html, new RegExp(`data-state="${state}"`));
    assert.match(html, re, state);
    assert.equal(/<textarea/.test(html), state !== 'closed', `${state}: the field`);
  }
  assert.match(chatPanelHtml(lib, 'sample', 'S-1', chat()), /data-act="attmenu:chat:sample:S-1"/, 'the app\'s own attach tool is in the box');
});

test('a reply on its way shows only in its own chat, also after a move to another object', async () => {
  let release;
  registerContract('slow', id => ({ history: async () => [], send: async () => 'Reply for ' + id, act: async () => {} }));
  registerContract('slow', id => ({ history: async () => [], send: () => new Promise(r => { release = () => r('Reply for ' + id); }) }));
  const { el } = host();
  let off = mountPanel(el, 'slow', 'A');
  await wait();
  el.querySelector('textarea').value = 'ask A';
  el.onsubmit({ preventDefault() {} });
  await wait();
  assert.equal(stateOf(store.get('slow', 'A')), 'reading');
  off(); off = mountPanel(el, 'slow', 'B'); await wait();
  release(); await wait(); await wait();
  assert.doesNotMatch(el.innerHTML, /Reply for A|ask A/, 'B shows nothing of A');
  assert.equal(store.get('slow', 'B').messages.length, 0);
  off(); off = mountPanel(el, 'slow', 'A'); await wait();
  assert.match(el.innerHTML, /Reply for A/, 'A has its reply when it comes back');
  off();
});

test('the text in the box is kept when a send fails, and Try again sends it', async () => {
  let n = 0;
  registerContract('flaky', sample({ send: async () => { if (n++ === 0) throw new Error('engine down'); return 'back'; } }));
  const { el } = host();
  mountPanel(el, 'flaky', 'F'); await wait();
  el.querySelector('textarea').value = 'my words';
  el.oninput({ target: el.querySelector('textarea') });
  el.onsubmit({ preventDefault() {} });
  await wait();
  assert.equal(el.querySelector('section').dataset.state, 'failed');
  assert.match(el.querySelector('textarea').textContent, /my words/);
  assert.match(el.innerHTML, /engine down/);
  await el.onclick({ target: el.querySelector('[data-cp-retry]') });
  assert.match(el.innerHTML, /back/);
});

test('a press on a proof, a question and the sample object each stores a start and an end and sends both', async () => {
  const sent = [];
  for (const kind of ['proof', 'question', 'sample']) registerContract(kind, sample({ press: async b => { sent.push(b); } }));
  for (const kind of ['proof', 'question', 'sample']) {
    const { el } = host();
    mountPanel(el, kind, 'X-1'); await wait(); await wait();
    const p = presses.list().filter(x => x.kind === kind && x.id === 'X-1').at(-1);
    assert.equal(p.version, PANEL_VERSION);
    assert.equal(typeof p.start, 'number'); assert.equal(typeof p.end, 'number');
    assert.deepEqual(sent.filter(b => b.kind === kind).map(b => b.event), ['start', 'end']);
    assert.ok(sent.every(b => b.version === PANEL_VERSION && b.id === 'X-1'));
  }
});

test('the panel has its own stylesheet, linked from the page, with a rule for each state', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../web/chatpanel.css', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.match(page, /href="chatpanel\.css"/);
  for (const sel of ['.cp-act', '.cp-done', '.cp-status', '.cp-fail', '.cp-box', '.cp-closed']) assert.ok(css.includes(sel), sel);
});

test('the reply list and the message box are the vendored AI Elements parts, and the view draws nothing by hand', async () => {
  const { readFileSync } = await import('node:fs');
  const view = readFileSync(new URL('../web/views/chatpanel.js', import.meta.url), 'utf8');
  assert.match(view, /lib\.panelMarkup\(/, 'the view draws through the vendored panel');
  assert.doesNotMatch(view, /<textarea|class="cp-msg|cp-empty/, 'no hand-built list or box is left');
  const html = chatPanelHtml(lib, 'sample', 'S-1', chat({ messages: [m('owner', 'Hi'), m('agent', 'Hello', { parts: [{ type: 'text', text: 'Hello' }, { type: 'tool-read_ticket', state: 'output-available', input: { id: 'T' }, output: { ok: true } }] })] }));
  assert.match(html, /role="log"/, 'Conversation');
  assert.match(html, /data-slot="collapsible"/, 'Tool');
  assert.match(html, /data-slot="input-group"/, 'PromptInput');
  assert.match(html, /Read ticket|read_ticket|tool-read_ticket/, 'the tool part is drawn');
  const src = readFileSync(new URL('../scripts/chat/panel.tsx', import.meta.url), 'utf8');
  for (const part of ['Conversation', 'Message', 'MessageResponse', 'PromptInput', 'Tool', 'Shimmer']) assert.match(src, new RegExp(`\\b${part}\\b`));
});

test('a streamed reply shows part by part, and Stop keeps the part that came', async () => {
  let push, finish; const gate = () => new Promise(r => { push = r; });
  registerContract('stream', sample({
    send: async ({ signal }) => (async function* () {
      yield [{ type: 'text', text: 'First part' }];
      await gate();
      if (signal.aborted) return;
      yield [{ type: 'text', text: 'First part and more' }, { type: 'tool-read_runs', state: 'input-available', input: {} }];
      await gate();
    })(),
  }));
  const { el } = host();
  mountPanel(el, 'stream', 'R'); await wait();
  el.querySelector('textarea').value = 'ask';
  el.onsubmit({ preventDefault() {} });
  await wait(); await wait();
  assert.equal(el.querySelector('section').dataset.state, 'replying');
  assert.match(el.innerHTML, /First part/);
  assert.ok(el.querySelector('[data-cp-stop]'), 'Stop is there while it replies');
  push(); await wait(); await wait();
  assert.match(el.innerHTML, /First part and more/);
  assert.match(el.innerHTML, /data-slot="collapsible"/, 'the tool part shows as it arrives');
  await el.onclick({ target: el.querySelector('[data-cp-stop]') });
  push(); await wait(); await wait();
  assert.notEqual(el.querySelector('section').dataset.state, 'replying');
  assert.match(el.innerHTML, /First part and more/, 'the part that came is kept');
  assert.equal(store.get('stream', 'R').messages.at(-1).parts.length, 2);
});

test('replyParts reads the engine\'s AI SDK message stream into the reply\'s parts so far', async () => {
  const chunks = [{ type: 'start' }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'Hel' }, { type: 'text-delta', id: 't', delta: 'lo' }, { type: 'text-end', id: 't' }, { type: 'finish' }];
  const body = chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
  const seen = [];
  for await (const parts of lib.replyParts(new Response(body, { headers: { 'content-type': 'text/event-stream' } }))) seen.push(parts.map(p => p.text).join(''));
  assert.ok(seen.length >= 2, 'more than one step');
  assert.equal(seen.at(-1), 'Hello');
});
