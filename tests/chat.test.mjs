// The Chat tab: the last tab of an outcome, a box the page mounts a fresh AI SDK chat into, and the demo engine's agent,
// which answers in the AI SDK's UI message stream format with read tools and file tools only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { headHtml, chatHtml } from '../web/views/outcome.js';
import { parseHash, makeHash } from '../web/model/route.js';
import { mountChats, chatRoute } from '../web/chat.js';
import { configure, currentFetch, useFetch } from '../web/core/api.js';
import { makeDom } from './helpers/dom.mjs';
import { outcomes } from '../web/model/outcomes.js';

const [o] = outcomes([{ id: 'OF-40', title: 'A runner <game>', stage: 'ready', body: 'Done when\n- a\n', updated: 1 }, { id: 'k1', parent: 'OF-40', stage: 'done', title: 'k1', body: '', updated: 1 }], { now: 5, runs: [] }).filter(x => x.id === 'OF-40');
const tabs = html => [...html.matchAll(/<a [^>]*>([A-Z][a-z ]+)/g)].map(m => m[1].trim());

test('Chat is the last tab of the outcome page and of the graph pane, and its address opens it', () => {
  assert.equal(tabs(headHtml(o, 'overview', 2, { now: 0 })).at(-1), 'Chat');
  assert.equal(tabs(headHtml(o, 'overview', 2, { side: true, now: 0 })).at(-1), 'Chat');
  assert.match(headHtml(o, 'chat', 2, { side: true, now: 0 }), /data-act="gtab:chat" aria-current="page">Chat/);
  assert.equal(parseHash('#/outcomes/OF-40/chat').tab, 'chat');
  assert.equal(makeHash({ view: 'outcomes', id: 'OF-40', tab: 'chat' }), '#/outcomes/OF-40/chat');
});

test('the Chat box is the page\'s own island, named for its outcome, with the title escaped', () => {
  const html = chatHtml(o);
  assert.match(html, /data-own data-chat="OF-40"/);
  assert.match(html, /data-title="A runner &lt;game&gt;"/);
  assert.deepEqual(chatRoute('OF 1'), { method: 'POST', path: '/api/outcomes/OF%201/chat' });
});

test('a new box gets one fresh chat on the outcome\'s route; a box that left the page is unmounted, so the next open is a new session', async () => {
  const { document } = makeDom(`<main>${chatHtml(o)}</main>`);
  const main = document.querySelector('main');
  configure({ base: 'http://engine', token: 'made-up' });
  const mounts = [], offs = [];
  const importChat = async () => ({ mountChat: (el, props) => { mounts.push(props); return () => offs.push(props.outcome.id); } });
  mountChats(main, { doc: document, importChat });
  mountChats(main, { doc: document, importChat }); // a redraw while it loads mounts nothing twice
  await new Promise(r => setTimeout(r));
  mountChats(main, { doc: document, importChat });
  await new Promise(r => setTimeout(r));
  assert.equal(mounts.length, 1);
  assert.deepEqual(mounts[0].outcome, { id: 'OF-40', title: 'A runner <game>' });
  assert.equal(mounts[0].api, 'http://engine/api/outcomes/OF-40/chat');
  assert.deepEqual(mounts[0].headers, { authorization: 'Bearer made-up' });
  assert.doesNotMatch(mounts[0].say('It starts at 2026-12-28 17:56 UTC'), /UTC/, "a time in a message reads in the reader's own zone");
  main.innerHTML = '<p>Overview</p>'; // another tab
  mountChats(main, { doc: document, importChat });
  assert.deepEqual(offs, ['OF-40']);
  main.innerHTML = chatHtml(o); // back to Chat
  mountChats(main, { doc: document, importChat });
  await new Promise(r => setTimeout(r));
  assert.equal(mounts.length, 2, 'a fresh session');
  configure({ base: undefined, token: undefined });
});

test('a chat bundle that fails to load says so in the box', async () => {
  const { document } = makeDom(`<main>${chatHtml(o)}</main>`);
  const main = document.querySelector('main');
  mountChats(main, { doc: document, importChat: () => Promise.reject(new Error('offline')) });
  await new Promise(r => setTimeout(r));
  assert.match(main.querySelector('[data-chat]').textContent, /could not load/);
});

// The demo engine's chat, read as the AI SDK client reads it: server-sent events of UI message chunks.
async function ask(id, text) {
  const r = await currentFetch()(`/api/outcomes/${id}/chat`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'c1', messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text }] }] }) });
  assert.equal(r.headers.get('x-vercel-ai-ui-message-stream'), 'v1');
  const raw = await r.text();
  assert.ok(raw.trimEnd().endsWith('data: [DONE]'));
  const chunks = raw.split('\n\n').filter(l => l.startsWith('data: {')).map(l => JSON.parse(l.slice(6)));
  return { chunks, text: chunks.filter(c => c.type === 'text-delta').map(c => c.delta).join(''), tools: chunks.filter(c => c.toolName).map(c => c.toolName) };
}

test('the demo agent answers a question from the outcome\'s data and files a ticket when asked, with read and file tools only', async () => {
  const before = currentFetch();
  const g = globalThis.setTimeout; globalThis.setTimeout = f => g(f, 0); // the demo paces its words; the test does not wait for them
  try {
    globalThis.location ??= { search: '' };
    (await import('../web/demo.js')).installDemo();
    const kids = (await (await currentFetch()('/api/tickets')).json()).filter(t => t.parent === 'OF-40');
    const q = await ask('OF-40', 'How far along is this outcome?');
    assert.equal(q.chunks[0].type, 'start');
    assert.equal(q.chunks.at(-1).type, 'finish');
    assert.deepEqual(q.tools, ['read_outcome', 'read_outcome']);
    assert.match(q.text, new RegExp(`OF-40 has ${kids.length} tickets: ${kids.filter(t => t.stage === 'done').length} done`));
    assert.match(q.text, /Still open:\n- Holds 60 fps/);

    const f = await ask('OF-40', 'File a ticket to add a retry to the import step');
    assert.deepEqual(new Set(f.tools), new Set(['file_ticket']));
    const filed = f.chunks.find(c => c.type === 'tool-output-available').output;
    assert.equal(filed.title, 'Add a retry to the import step');
    const now = (await (await currentFetch()('/api/tickets')).json()).find(t => t.id === filed.id);
    assert.equal(now.parent, 'OF-40', 'the ticket is filed under the outcome');

    for (const name of [...q.tools, ...f.tools]) assert.match(name, /^(read_[a-z_]+|file_(ticket|outcome))$/, `${name} is a read or a filing`);
    const miss = await currentFetch()('/api/outcomes/NOPE-1/chat', { method: 'POST', body: '{}' });
    assert.equal(miss.status, 404);
  } finally { useFetch(before); globalThis.setTimeout = g; }
});

test('the vendored bundle is one ES module that exports mountChat, with its licenses beside it', () => {
  const js = readFileSync(new URL('../web/vendor/chat/chat.js', import.meta.url), 'utf8');
  assert.match(js, /export\s*\{[^}]*\bas mountChat\b|export\s*\{[^}]*\bmountChat\b/);
  assert.match(js.split('\n')[0], /ai \d+\.\d+\.\d+, @ai-sdk\/react \d/);
  assert.match(readFileSync(new URL('../web/vendor/chat/LICENSES.txt', import.meta.url), 'utf8'), /AI Elements .*Apache-2\.0/);
});

test('the vendored scripts hold no ".local" property read, which a public-tree check takes for a host name', () => {
  for (const f of ['../web/vendor/chat/chat.js', '../web/vendor/plot.js']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /[\w$)\]]\.local\b/, f);
  }
});
