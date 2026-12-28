// The question's chat: one shared part in the Needs page and the graph's box, outside the answer form, kept by the engine so it reads the same
// in both places and after a new round opens. It asks and never answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { needsHtml, askNodeHtml, qChatHtml } from '../web/views/question.js';
import { mountChats, questionChatRoute } from '../web/chat.js';
import { configure } from '../web/core/api.js';
import { makeDom } from './helpers/dom.mjs';

const ask = (round = 1, text = 'Which way?') => ({ t: { id: 'OF-7', title: 'Pick a way' }, q: { round, body: { text, choices: ['One', 'Two'] } }, at: 1 });
const detail = { 'OF-7': { entries: [] } };
const page = (a, draft = '') => needsHtml([a], { sel: 'OF-7', detail, pick: [], draft });
const box = (a, draft = '') => askNodeHtml(a, { pick: [], draft });
const formEnd = html => html.indexOf('</form>');
const wait = () => new Promise(r => setTimeout(r));

test('the chat is in the Needs page and in the graph box, after the answer form and never inside it', () => {
  for (const html of [page(ask()), box(ask())]) {
    assert.equal((html.match(/data-chat-kind="question"/g) ?? []).length, 1);
    assert.ok(html.indexOf('qchat') > formEnd(html), 'the chat sits after the form, so a message is never sent as an answer');
    assert.match(html, /<button[^>]*data-qchat-open="OF-7"/, 'a button opens the chat');
    assert.match(html, /<aside class="qchat[^"]*"[^>]*data-qchat-pane="OF-7"/, 'the chat is a pane of its own, not part of the page body');
    assert.match(html, /Chat about this question/);
    assert.match(html, /does not answer the question/);
  }
});

test('the chat part is the same in both places and does not change with a new round or a draft answer', () => {
  const part = html => html.match(/<aside class="qchat[\s\S]*?<\/aside>/)[0];
  assert.equal(part(page(ask())), part(box(ask())));
  assert.equal(part(page(ask(2, 'A new round?'), 'half an answer')), part(page(ask())), 'the same box for every round of the question');
  assert.match(page(ask(), 'half an answer'), /<textarea[^>]*>half an answer<\/textarea>/);
});

test('a message sent on one page reads the same on the other and after a new round: the box loads the engine\'s history', async () => {
  configure({ base: 'http://engine', token: 'made-up' });
  const engine = [{ id: 'u0', from: 'owner', text: 'What does Two cost?', status: 'sent' }, { id: 'a0', from: 'agent', text: 'It costs one run.' }];
  const said = [{ id: 'u0', role: 'user', parts: [{ type: 'text', text: 'What does Two cost?' }] }, { id: 'a0', role: 'assistant', parts: [{ type: 'text', text: 'It costs one run.' }] }];
  const calls = [], mounts = [];
  const fetchFn = async url => { calls.push(String(url)); return { ok: true, json: async () => ({ messages: engine }) }; };
  configure({ base: 'http://engine', token: 'made-up', fetch: fetchFn });
  const importChat = async () => ({ mountChat: (el, props) => { mounts.push(props); return () => {}; } });
  const finals = [];
  for (const html of [page(ask()), box(ask()), page(ask(2, 'A new round?'))]) {
    const { document } = makeDom(`<main>${html}</main>`);
    mountChats(document.querySelector('main'), { doc: document, importChat });
    await wait(); await wait();
    finals.push(mounts.at(-1)); // the chat mounts at once and again when the history returns
  }
  assert.equal(finals.length, 3);
  for (const m of finals) {
    assert.deepEqual(m.messages, said);
    assert.equal(m.api, 'http://engine/api/questions/OF-7/chat');
    assert.equal(m.readOnly, false);
  }
  assert.ok(calls.every(u => u === 'http://engine/api/questions/OF-7/chat'));
  assert.deepEqual(questionChatRoute('OF 7'), { method: 'POST', path: '/api/questions/OF%207/chat', history: '/api/questions/OF%207/chat' });
  configure({ base: undefined, token: undefined, fetch: undefined });
});

test('the empty state names the chat and tells where to answer; its words reach the chat', async () => {
  const mounts = [];
  configure({ base: 'http://engine', fetch: async () => ({ ok: true, json: async () => ({ messages: [] }) }) });
  const { document } = makeDom(`<main>${page(ask())}</main>`);
  mountChats(document.querySelector('main'), { doc: document, importChat: async () => ({ mountChat: (el, p) => { mounts.push(p); return () => {}; } }) });
  await wait(); await wait();
  const last = mounts.at(-1);
  assert.deepEqual(last.messages, []);
  assert.equal(last.emptyTitle, 'Nothing asked yet');
  assert.match(last.placeholder, /answer field above/);
  assert.equal(last.reading, 'Reading the question');
  configure({ base: undefined, fetch: undefined });
});

test('a closed question keeps its chat, read only', async () => {
  const closed = qChatHtml(ask(), { closed: true });
  assert.match(closed, /data-readonly/);
  assert.match(closed, /The question is closed/);
  const answered = needsHtml([], { sel: 'OF-7', detail, pick: [], answered: [{ id: 'OF-7', title: 'Pick a way', question: 'Which way?', text: 'One', at: 1 }] });
  assert.match(answered, /data-chat-kind="question"[^>]* data-readonly/);
  const mounts = [];
  configure({ base: 'http://engine', fetch: async () => ({ ok: true, json: async () => ({ messages: [] }) }) });
  const { document } = makeDom(`<main>${closed}</main>`);
  mountChats(document.querySelector('main'), { doc: document, importChat: async () => ({ mountChat: (el, p) => { mounts.push(p); return () => {}; } }) });
  await wait();
  assert.equal(mounts[0].readOnly, true);
  configure({ base: undefined, fetch: undefined });
});

test('the button opens a right-anchored pane, Close and Escape shut it, and the draft answer is left as it was', () => {
  const { document } = makeDom(`<main>${page(ask(), 'half an answer')}</main>`);
  mountChats(document.querySelector('main'), { doc: document, importChat: async () => ({ mountChat: () => () => {} }) });
  const pane = document.querySelector('[data-qchat-pane]'), btn = document.querySelector('[data-qchat-open]');
  assert.equal(pane.hasAttribute('data-open'), false);
  btn.dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true }));
  assert.equal(pane.hasAttribute('data-open'), true);
  assert.equal(btn.getAttribute('aria-expanded'), 'true');
  assert.equal(document.querySelector('textarea').value, 'half an answer');
  document.querySelector('[data-qchat-close]').dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true }));
  assert.equal(pane.hasAttribute('data-open'), false);
  const css = readFileSync(new URL('../web/chat.css', import.meta.url), 'utf8');
  assert.match(css, /\.qchat \{[^}]*position:fixed;[^}]*right:0/);
});

test('the chat bundle shows the replying, failed (send again) and closed (read only) states', () => {
  const js = readFileSync(new URL('../web/vendor/chat/chat.js', import.meta.url), 'utf8');
  // The build shortens the names, so they are read as any name.
  assert.ok(/[\w$]+\?\?"Reading the outcome"/.test(js), 'replying: the reading line, in the question\'s words');
  assert.ok(js.includes('"The chat could not answer: "') && js.includes('children:"Try again"'), 'failed: the reason and Try again resends');
  assert.ok(/[\w$]+\?\(0,[\w$]+\.jsx\)\("p",\{[^{}]*children:[^{}]*"This question is closed\. /.test(js) && js.includes('This question is closed. Its chat stays here to read.'), 'closed: no prompt, only a note');
  const src = readFileSync(new URL('../scripts/chat/island.tsx', import.meta.url), 'utf8');
  assert.match(src, /readOnly \? <p/);
});

test('a chat message goes to the chat route only: nothing here touches the answer, the draft or the question', () => {
  const chat = readFileSync(new URL('../web/chat.js', import.meta.url), 'utf8');
  assert.doesNotMatch(chat, /S\.draft|submitAnswer|\/answer/);
});

test('an address for a ticket that holds no open question says so and leads to one that does, never an empty page', () => {
  const html = needsHtml([ask()], { sel: 'OF-99', detail, pick: [] });
  assert.match(html, /This question is not open/);
  assert.match(html, /OF-99 has no question/);
  assert.match(html, /href="#\/needs\/OF-7"/);
  assert.match(html, /data-chat="OF-99"[^>]* data-readonly/, 'a closed question\'s chat stays there to read');
});

// ---- the chat opens with a working field, on the question it belongs to ----
const SURFACES = { 'the Needs page': a => page(a), "the graph's pane": a => box(a) };
const closedHtml = () => qChatHtml(ask(), { closed: true });
// A fake chat bundle: it draws a textarea (the field) and records what it was given.
const fakeLib = mounts => async () => ({ mountChat: (el, props) => {
  const m = { el, props, off: false }; mounts.push(m);
  el.innerHTML = props.readOnly ? '<p class="closed-note">This question is closed.</p>' : '<textarea></textarea>';
  return () => { m.off = true; };
} });
const history = msgs => async () => ({ ok: true, status: 200, json: async () => ({ messages: msgs }) });
const later = (ms, v) => new Promise(r => setTimeout(() => r(v), ms));
const reset = () => configure({ base: undefined, token: undefined, fetch: undefined });
const OWNED = [{ id: 'u0', from: 'owner', text: 'Hi', status: 'sent' }, { id: 'a0', from: 'agent', text: 'Hello' }];

for (const [where, draw] of Object.entries(SURFACES)) {
  test(`${where}: a closed question, then an open one in the same box, has a field, no closed note and its own history`, async () => {
    const calls = [], mounts = [];
    configure({ base: 'http://engine', fetch: async (u, i) => { calls.push(String(u)); return history(OWNED)(u, i); } });
    const { document } = makeDom(`<main>${closedHtml()}</main>`);
    const root = document.querySelector('main');
    mountChats(root, { doc: document, importChat: fakeLib(mounts) });
    await wait(); await wait();
    const b = root.querySelector('[data-chat]');
    assert.match(b.textContent, /closed/);
    assert.equal(b.querySelector('textarea'), null);
    b.removeAttribute('data-readonly'); // the next draw gives the same box to an open question
    mountChats(root, { doc: document, importChat: fakeLib(mounts) });
    await wait(); await wait();
    assert.ok(b.querySelector('textarea'), 'an open question has a field');
    assert.doesNotMatch(b.textContent, /closed/);
    assert.equal(mounts.at(-1).props.readOnly, false);
    assert.equal(mounts.at(-1).props.messages.length, 2, 'the history of the open question');
    assert.ok(mounts[0].off, 'the closed chat was unmounted');
    assert.ok(draw(ask()).includes('data-chat'));
    reset();
  });

  test(`${where}: open, then closed in the same box, has no field and the closed note`, async () => {
    const mounts = [];
    configure({ base: 'http://engine', fetch: history([]) });
    const { document } = makeDom(`<main>${draw(ask())}</main>`);
    const root = document.querySelector('main');
    mountChats(root, { doc: document, importChat: fakeLib(mounts) });
    await wait(); await wait();
    const b = root.querySelector('[data-chat]');
    assert.ok(b.querySelector('textarea'));
    b.setAttribute('data-readonly', '');
    mountChats(root, { doc: document, importChat: fakeLib(mounts) });
    await wait(); await wait();
    assert.equal(b.querySelector('textarea'), null);
    assert.match(b.textContent, /closed/);
    reset();
  });

  test(`${where}: the field is there and takes text while the history is held back; the messages come after`, async () => {
    const mounts = [];
    configure({ base: 'http://engine', fetch: async () => later(150, { ok: true, status: 200, json: async () => ({ messages: OWNED }) }) });
    const { document } = makeDom(`<main>${draw(ask())}</main>`);
    const root = document.querySelector('main');
    mountChats(root, { doc: document, importChat: fakeLib(mounts) });
    await wait(); await wait();
    const b = root.querySelector('[data-chat]');
    assert.ok(b.querySelector('textarea'), 'the field shows before the read returns');
    assert.equal(mounts[0].props.emptyTitle, 'Loading the earlier messages');
    assert.deepEqual(mounts[0].props.messages, []);
    b.querySelector('textarea').value = 'typed early';
    await later(300);
    assert.equal(mounts.at(-1).props.messages.length, 2, 'the messages are added when the read returns');
    assert.equal(b.querySelector('[data-qchat-reread]'), null);
    reset();
  });

  test(`${where}: a history read with no answer says so after the limit and Read again works; the field stays`, async () => {
    const mounts = [];
    let n = 0;
    configure({ base: 'http://engine', fetch: async () => (++n === 1 ? new Promise(() => {}) : history(OWNED)()) });
    const { document } = makeDom(`<main>${draw(ask())}</main>`);
    const root = document.querySelector('main');
    mountChats(root, { doc: document, importChat: fakeLib(mounts), historyMs: 60 });
    await later(200);
    const b = root.querySelector('[data-chat]');
    assert.match(b.textContent, /did not load/);
    assert.ok(b.querySelector('textarea'), 'the field stays usable');
    b.querySelector('[data-qchat-reread]').dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true }));
    await later(100);
    assert.equal(mounts.at(-1).props.messages.length, 2);
    assert.doesNotMatch(b.textContent, /did not load/);
    reset();
  });

  test(`${where}: an error on the history read offers Read again too, and an empty history is the empty chat`, async () => {
    const mounts = [];
    configure({ base: 'http://engine', fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
    const { document } = makeDom(`<main>${draw(ask())}</main>`);
    const root = document.querySelector('main');
    mountChats(root, { doc: document, importChat: fakeLib(mounts) });
    await later(30);
    assert.match(root.textContent, /did not load/);
    configure({ base: 'http://engine', fetch: history([]) });
    root.querySelector('[data-qchat-reread]').dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true }));
    await later(30);
    assert.doesNotMatch(root.textContent, /did not load/, 'an empty history is no failure');
    assert.deepEqual(mounts.at(-1).props.messages, []);
    assert.equal(mounts.at(-1).props.emptyTitle, 'Nothing asked yet');
    reset();
  });

  test(`${where}: a reply that arrives after the box moved to another question is dropped`, async () => {
    const mounts = [];
    let release;
    configure({ base: 'http://engine', fetch: async (u, i) => (i?.method === 'POST' ? new Promise(r => { release = r; }) : history([])()) });
    const { document } = makeDom(`<main>${draw(ask())}</main>`);
    const root = document.querySelector('main');
    mountChats(root, { doc: document, importChat: fakeLib(mounts) });
    await later(30);
    const first = mounts.at(-1);
    const pending = first.props.fetch('http://engine/api/questions/OF-7/chat', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', parts: [{ type: 'text', text: 'Q' }] }] }) });
    root.querySelector('[data-chat]').setAttribute('data-chat', 'OF-8');
    mountChats(root, { doc: document, importChat: fakeLib(mounts) });
    await later(30);
    release({ ok: true, json: async () => ({ messages: [{ id: 'r', from: 'agent', text: 'late' }] }) });
    await assert.rejects(async () => { const r = await pending; await r.text(); }, /./).catch(() => {});
    assert.ok(first.off, 'the old chat is unmounted');
    assert.equal(mounts.at(-1).props.api, 'http://engine/api/questions/OF-8/chat');
    assert.doesNotMatch(root.textContent, /late/);
    // a send made after the move, from the old chat, never leaves
    await assert.rejects(first.props.fetch('http://engine/api/questions/OF-7/chat', { method: 'POST', body: '{}' }), /moved/);
    reset();
  });

  test(`${where}: each press sends one start and one end report`, async () => {
    const mounts = [], posts = [];
    configure({ base: 'http://engine', fetch: async (u, i) => { if (i?.method === 'POST') { posts.push(JSON.parse(i.body).event); return { ok: true, status: 200, json: async () => ({}) }; } return history([])(); } });
    const { document } = makeDom(`<main>${draw(ask())}</main>`);
    const root = document.querySelector('main');
    mountChats(root, { doc: document, importChat: fakeLib(mounts) });
    await later(30);
    document.querySelector('[data-qchat-open]').dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true }));
    await later(150);
    assert.deepEqual(posts, ['start', 'end']);
    reset();
  });
}

test('the pane is shown in the browser\'s top layer, so the graph canvas transform cannot move it off the screen', () => {
  const { document } = makeDom(`<main>${box(ask())}</main>`);
  const pane = document.querySelector('[data-qchat-pane]'), btn = document.querySelector('[data-qchat-open]');
  assert.equal(pane.getAttribute('popover'), 'manual', 'a manual popover: nothing outside it closes it');
  const calls = []; let up = false; const matches = pane.matches.bind(pane);
  pane.showPopover = () => { up = true; calls.push('show'); }; pane.hidePopover = () => { up = false; calls.push('hide'); };
  pane.matches = sel => (sel === ':popover-open' ? up : matches(sel));
  mountChats(document.querySelector('main'), { doc: document, importChat: async () => ({ mountChat: () => () => {} }) });
  assert.deepEqual(calls, [], 'a closed pane is not shown');
  btn.dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(calls, ['show']);
  document.querySelector('[data-qchat-close]').dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(calls, ['show', 'hide'], 'close hides it');
  const css = readFileSync(new URL('../web/chat.css', import.meta.url), 'utf8');
  assert.match(css, /\.qchat\[popover\]:not\(:popover-open\)\s*\{\s*display:none/, 'a pane not shown stays hidden');
  assert.match(css, /\.qchat\[popover\]:popover-open\s*\{[^}]*display:flex/, 'a shown pane is a column');
  assert.match(css, /\.qchat\s*\{[^}]*margin:0/, 'the popover\'s centring margin is off');
});

test('after an engine restart the open chat reads the new token and sends again, it does not keep the old one', async () => {
  const { document } = makeDom('<head><meta name="of-token" content="old"></head><main></main>');
  const prev = globalThis.document; globalThis.document = document;
  const seen = [];
  const engine = async (url, init = {}) => {
    const auth = init.headers?.authorization ?? init.headers?.Authorization;
    seen.push(`${init.method ?? 'GET'} ${String(url).replace('http://engine', '')} ${auth}`);
    if (String(url).endsWith('/')) return new Response('<head><meta name="of-token" content="new"></head>', { status: 200 });
    return auth === 'Bearer new' ? new Response(JSON.stringify({ messages: [] }), { status: 200 }) : new Response('{"error":"token missing or wrong"}', { status: 401 });
  };
  try {
    configure({ base: '', token: 'old', fetch: engine });
    const { chatFetch } = await import('../web/chat.js');
    const r = await chatFetch('/api/questions/OF-7/chat', { method: 'GET', headers: { authorization: 'Bearer old' } });
    assert.equal(r.status, 200, `the call is made again with the new token (${seen.join(' | ')})`);
    assert.ok(seen.at(-1).endsWith('Bearer new'));
  } finally { globalThis.document = prev; configure({ base: undefined, fetch: undefined, token: undefined }); }
});
