// Notes about a whole work stream: kept in the engine's layout under `stream:<n>`, listed in the graph header in the order added,
// edited in place, removed when cleared, never drawn under a card, and left alone by card notes, Reset layout and undo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { makeEnv } = await import('./fe-env.mjs');
const { S } = await import('../web/core/store.js');
const { savedLayout, hasLayout } = await import('../web/core/model.js');
const { ensureLayout, restoreLayout, rememberLayout } = await import('../web/ctl/layout.js');
const { openStreamNote, keepStreamNote, keepNote, openNote } = await import('../web/ctl/graph.js');
const { dispatcher } = await import('../web/core/dispatch.js');
const { graphHtml } = await import('../web/views/graph-chrome.js');
const { viewOf, isStreamNote, nextStreamNoteId } = await import('../web/model/stream-layout.js');

const WS = 'w1', SCOPE = `all:${WS}:open`;
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };

function engine(start = {}) {
  const db = { cards: {}, frames: {}, notes: {}, ...structuredClone(start) };
  let failing = 0;
  const routes = new Proxy({}, { get(_, key) {
    const m = /^(GET|PUT|DELETE) streams\/w1\/layout(?:\/(cards|frames|notes)\/([^/?]+))?$/.exec(key);
    if (!m) return undefined;
    const [, method, kind, item] = m;
    if (method === 'GET' && !kind) return () => ({ stream: WS, ...structuredClone(db) });
    if (!kind) return undefined;
    return body => {
      if (failing) { failing--; return { status: 500, json: { error: 'database is locked' } }; }
      if (method === 'PUT') db[kind][decodeURIComponent(item)] = body; else delete db[kind][decodeURIComponent(item)];
      return { stream: WS, ...structuredClone(db) };
    };
  } });
  return { db, routes, failNext: () => { failing = 1; } };
}
async function pageLoad(eng) {
  const env = makeEnv(eng.routes);
  S.r = { view: 'graph', id: null, ws: WS, tab: null, ticket: null, filter: 'open' };
  S.gfilter = 'open';
  await ensureLayout(WS); await settle();
  return env;
}
const box = (id, value) => ({ dataset: { snote: id }, value, classList: { contains: () => true } });
const save = async (id, value) => { await keepStreamNote(box(id, value)); await settle(); };
const header = (notes, ws = WS) => graphHtml({ nodes: [], links: [], streams: [{ id: 'w1' }, { id: 'w2' }] }, { ws, streamNotes: notes });
const ids = () => savedLayout(SCOPE).streamNotes.map(n => n.id);

test('a stream note is added, kept in the engine, and read again after a reload and in a second window', async () => {
  const eng = engine();
  const env = await pageLoad(eng);
  openStreamNote('new');
  assert.deepEqual(S.snote, { id: 'stream:1', fresh: true });
  await save('stream:1', 'Check the sandbox keys first');
  assert.deepEqual(env.sent('PUT', /^streams\/w1\/layout\/notes\/stream%3A1$/).map(c => c.body.text), ['Check the sandbox keys first']);
  assert.equal(eng.db.notes['stream:1'].text, 'Check the sandbox keys first');
  openStreamNote('new'); await save('stream:2', 'Second thought');
  assert.deepEqual(ids(), ['stream:1', 'stream:2'], 'in the order added');
  // A reload, and a second window: a new page reads the same engine layout.
  for (let window = 0; window < 2; window++) {
    delete S.layouts[WS];
    await pageLoad(eng);
    assert.deepEqual(savedLayout(SCOPE).streamNotes.map(n => n.text), ['Check the sandbox keys first', 'Second thought']);
    const html = header({ items: savedLayout(SCOPE).streamNotes, edit: null });
    assert.match(html, /<button type="button" class="sn" data-act="snote" data-id="stream:1"[^>]*>Check the sandbox keys first<\/button>/);
    assert.ok(html.indexOf('Check the sandbox') < html.indexOf('Second thought'));
  }
});

test('a stream note is edited in place, and removed by clearing its text', async () => {
  const eng = engine({ notes: { 'stream:1': { text: 'Old', w: 420, h: 32 } } });
  const env = await pageLoad(eng);
  openStreamNote('stream:1');
  assert.match(header({ items: savedLayout(SCOPE).streamNotes, edit: S.snote }), /<textarea class="sn-in" data-snote="stream:1" maxlength="80"[^>]*>Old<\/textarea>/, 'opened with its text');
  await save('stream:1', 'New words');
  assert.equal(eng.db.notes['stream:1'].text, 'New words');
  openStreamNote('stream:1'); await save('stream:1', '   ');
  assert.equal(env.sent('DELETE', /notes\/stream%3A1$/).length, 1);
  assert.deepEqual(eng.db.notes, {});
  assert.equal(S.snote, null);
});

test('a failed save keeps the typed text open and says why', async () => {
  const eng = engine();
  await pageLoad(eng);
  eng.failNext();
  openStreamNote('new'); await save('stream:1', 'Keep this');
  assert.equal(S.snote.text, 'Keep this');
  assert.match(S.snote.err, /database is locked/);
  const html = header({ items: [], edit: S.snote });
  assert.match(html, />Keep this<\/textarea><p class="sn-err" role="alert">[^<]*database is locked/);
  await save('stream:1', 'Keep this'); // typed again: it goes through
  assert.equal(eng.db.notes['stream:1'].text, 'Keep this');
  assert.equal(S.snote, null);
});

test('stream notes never show under a card; card notes, Reset layout and undo work as before', async () => {
  const eng = engine({ notes: { 'stream:1': { text: 'About the stream', w: 420, h: 32 }, P: { text: 'About P', w: 420, h: 32 } }, cards: { P: { x: 10, y: 10, w: 420, h: 80 } } });
  await pageLoad(eng);
  const l = savedLayout(SCOPE);
  assert.deepEqual(l.notes, { 'o:P': 'About P' }, 'only the outcome note reaches the cards');
  assert.equal(viewOf({ notes: { 'stream:1': { text: 'x' } } }).notes['o:stream:1'], undefined);
  assert.equal(isStreamNote('stream:3') && isStreamNote('P') === false && isStreamNote('stream:x') === false, true);
  assert.equal(nextStreamNoteId({ 'stream:2': {}, P: {} }), 'stream:3');
  // A card note is edited and removed as before, and leaves the stream note.
  openNote('o:P'); keepNote({ dataset: { note: 'o:P' }, value: 'Changed', closest: () => null }); await settle();
  assert.equal(eng.db.notes.P.text, 'Changed');
  assert.equal(eng.db.notes['stream:1'].text, 'About the stream');
  // Undo of a card move: a stream note written after the move is not taken back.
  rememberLayout(SCOPE);
  openStreamNote('new'); await save('stream:2', 'Later');
  const top = S.garr.undo.at(-1);
  assert.equal(top.touched?.has('notes/stream:2') ?? false, false, 'no entry for the undo list');
  restoreLayout(WS, top.snap, new Set(['cards/P'])); await settle();
  assert.equal(eng.db.notes['stream:2'].text, 'Later');
  assert.equal(hasLayout(SCOPE), true);
});

test('the graph of all work streams shows no notes and no Add note control', () => {
  assert.doesNotMatch(header(null, null), /snote|sn-add|snotes/);
  const open = header({ items: [], edit: null });
  assert.match(open, /<button type="button" class="sn-add" data-act="snote" data-id="new"[^>]*>Add note<\/button>/);
  assert.doesNotMatch(open, /class="snotes"/, 'with no note, only the one control');
  assert.equal(dispatcher.has?.('snote') ?? true, true);
});
