// The note of a work stream: one Markdown card on the graph, at the top left of the canvas under the ribbon, never in the ribbon.
// It is kept in the engine's layout under `stream:<n>` (the lowest n holds the text; a stream with several stored notes shows them as one and
// its first save joins them into the first and removes the others), sized 320 x 160, up to 4,000 characters with new lines kept (never through
// noteText, which keeps the notes under outcome cards at one line of 80), drawn by ui/markdown.js with single new lines kept, and left alone
// by card notes, Reset layout and undo. Browser checks of the card's place and pointer are in stream-note-card.test.mjs.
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
const { graphHtml } = await import('../web/views/graph-chrome.js');
const { markdown } = await import('../web/ui/markdown.js');
const { viewOf, isStreamNote, nextStreamNoteId, noteText, joinStreamNotes, STREAM_NOTE_MAX } = await import('../web/model/stream-layout.js');

const WS = 'w1', SCOPE = `all:${WS}:open`;
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };

// failAt: the n-th write or removal (from 1) is refused, as a stop half way.
function engine(start = {}, failAt = 0) {
  const db = { cards: {}, frames: {}, notes: {}, ...structuredClone(start) };
  let writes = 0, failing = 0;
  const routes = new Proxy({}, { get(_, key) {
    const m = /^(GET|PUT|DELETE) streams\/w1\/layout(?:\/(cards|frames|notes)\/([^/?]+))?$/.exec(key);
    if (!m) return undefined;
    const [, method, kind, item] = m;
    if (method === 'GET' && !kind) return () => ({ stream: WS, ...structuredClone(db) });
    if (!kind) return undefined;
    return body => {
      writes++;
      if (failing || (failAt && writes === failAt)) { failing = Math.max(0, failing - 1); return { status: 500, json: { error: 'database is locked' } }; }
      if (method === 'PUT') db[kind][decodeURIComponent(item)] = body; else delete db[kind][decodeURIComponent(item)];
      return { stream: WS, ...structuredClone(db) };
    };
  } });
  return { db, routes, failNext: () => { failing = 1; } };
}
async function pageLoad(eng) {
  const env = makeEnv(eng.routes);
  S.r = { view: 'graph', id: null, ws: WS, tab: null, ticket: null, filter: 'open' };
  S.gfilter = 'open'; S.snote = null;
  delete S.layouts[WS];
  await ensureLayout(WS); await settle();
  return env;
}
// Type text into the open card and leave it (a click away), or press Cmd+Enter.
const box = value => ({ value, classList: { contains: c => c === 'sn-in' } });
const type = async (value, how = 'away') => { S.snote.text = value; await keepStreamNote(box(value)); await settle(); };
const joined = () => joinStreamNotes(savedLayout(SCOPE).streamNotes.map(n => n.text));
const card = n => graphHtml({ nodes: [], links: [], streams: [{ id: 'w1' }, { id: 'w2' }] }, { ws: WS, streamNotes: n });
const view = () => ({ text: joined(), edit: S.snote });
const notes = db => Object.fromEntries(Object.entries(db.notes).map(([k, v]) => [k, v.text]));

test('with no note the graph shows only the Add note button, and a note shows only as a card, never in the ribbon', async () => {
  await pageLoad(engine());
  const none = card(view());
  assert.match(none, /<div class="gfloat ntf"><button[^>]*class="[^"]*nt-add[^"]*"[^>]*data-act="snote" aria-label="Add note" title="Add note"/);
  assert.doesNotMatch(none, /nt-card|class="sn |snotes|sn-add/);
  const ribbon = html => html.slice(html.indexOf('class="gleft"'), html.indexOf('gcam'));
  assert.doesNotMatch(ribbon(none), /note/i, 'nothing of the note in the ribbon');
  const some = card({ text: 'Hello', edit: null });
  assert.match(some, /class="gfloat ntf nt-card"/);
  assert.doesNotMatch(some, /nt-add/, 'the card stands in place of the button');
  assert.doesNotMatch(ribbon(some), /note/i);
  // All work streams (no ws), and the single stream with no picker: the first has none, the second the same button.
  assert.doesNotMatch(graphHtml({ nodes: [], links: [], streams: [] }, { ws: null, streamNotes: null }), /ntf|Add note/);
  assert.match(graphHtml({ nodes: [], links: [], streams: [{ id: 'w1' }] }, { ws: WS, streamNotes: { text: '', edit: null } }), /nt-add/);
});

test('a note is added from the button, kept at 320 x 160, and read again after a reload', async () => {
  const eng = engine();
  const env = await pageLoad(eng);
  openStreamNote();
  assert.deepEqual({ ws: S.snote.ws, text: S.snote.text }, { ws: WS, text: '' });
  assert.match(card(view()), /<textarea class="sn-in"[^>]*><\/textarea>/);
  await type('# Plan\n\nCheck the sandbox keys first');
  assert.equal(S.snote, null);
  const put = env.sent('PUT', /^streams\/w1\/layout\/notes\/stream%3A1$/);
  assert.equal(put.length, 1);
  assert.equal(put[0].body.text, '# Plan\n\nCheck the sandbox keys first');
  assert.equal(S.layouts[WS].notes['stream:1'].w, 320); assert.equal(S.layouts[WS].notes['stream:1'].h, 160);
  await pageLoad(eng);
  assert.equal(joined(), '# Plan\n\nCheck the sandbox keys first');
});

test('cleared text is saved as empty text, never deleted, and brings the button back; opening and leaving an empty card writes nothing', async () => {
  const eng = engine({ notes: { 'stream:1': { text: 'Old', w: 320, h: 160 } } });
  const env = await pageLoad(eng);
  openStreamNote();
  assert.equal(S.snote.text, 'Old', 'opened with its text');
  await type('  \n ');
  assert.equal(eng.db.notes['stream:1'].text, '');
  assert.equal(env.sent('DELETE', /./).length, 0, 'the note is not deleted: its size is kept');
  assert.match(card(view()), /nt-add/);
  const empty = engine();
  const e2 = await pageLoad(empty);
  openStreamNote(); await type('');
  assert.equal(e2.sent('PUT', /./).length, 0);
  assert.deepEqual(empty.db.notes, {});
});

test('Esc drops the change; the card can be opened again with the saved text', async () => {
  const eng = engine({ notes: { 'stream:1': { text: 'Kept', w: 320, h: 160 } } });
  await pageLoad(eng);
  openStreamNote(); S.snote.text = 'Typed and dropped';
  S.snote = null; // Esc (ctl/graph.js): no save
  await settle();
  assert.equal(eng.db.notes['stream:1'].text, 'Kept');
  openStreamNote();
  assert.equal(S.snote.text, 'Kept');
});

test('a 4,000 character note with new lines is read back whole; text over the limit is refused, never cut', async () => {
  const eng = engine();
  await pageLoad(eng);
  const line = 'Line of words with **bold** and a trailing space \n';
  let text = ''; while ([...text].length + [...line].length <= STREAM_NOTE_MAX) text += line; text += '😀'.repeat(STREAM_NOTE_MAX - [...text].length);
  assert.equal([...text].length, 4000);
  openStreamNote(); await type(text);
  assert.equal(eng.db.notes['stream:1'].text, text, 'every character, new lines and spaces kept');
  await pageLoad(eng);
  assert.equal(joined(), text);
  openStreamNote(); await type(`${text}x`);
  assert.equal(eng.db.notes['stream:1'].text, text, 'the over-long text was not written');
  assert.match(S.snote.err, /1 characters over the 4000/);
  assert.equal(S.snote.text, `${text}x`, 'the typed text stays open');
  assert.match(card(view()), /<p class="sn-err" role="alert">[^<]*1 characters over/);
  assert.match(card(view()), /data-left>1 over</);
});

test('a note under an outcome card still holds one line of at most 80 characters', () => {
  assert.equal([...noteText('x'.repeat(200))].length, 80);
  assert.equal(noteText('two\n lines\there'), 'two lines here');
});

test('near the limit the card says how many characters are left, and says nothing far from it', () => {
  assert.match(card({ text: 'x', edit: { text: 'a'.repeat(3900) } }), /data-left>100 left</);
  assert.match(card({ text: 'x', edit: { text: 'a'.repeat(100) } }), /data-left><\/span>/);
});

test('a failed save keeps the typed text open and says why; the same text then goes through', async () => {
  const eng = engine();
  await pageLoad(eng);
  eng.failNext();
  openStreamNote(); await type('Keep this');
  assert.equal(S.snote.text, 'Keep this');
  assert.match(S.snote.err, /database is locked/);
  assert.match(card(view()), />Keep this<\/textarea><p class="sn-err" role="alert">[^<]*database is locked/);
  await keepStreamNote(box('Keep this')); await settle();
  assert.equal(eng.db.notes['stream:1'].text, 'Keep this');
  assert.equal(S.snote, null);
});

test('several stored notes show as one, in order, each on its own line; the first save keeps one and removes the others', async () => {
  const eng = engine({ notes: { 'stream:2': { text: 'Second', w: 630, h: 32 }, 'stream:1': { text: 'First', w: 630, h: 32 }, 'stream:3': { text: 'Third', w: 630, h: 32 } } });
  const env = await pageLoad(eng);
  assert.equal(joined(), 'First\nSecond\nThird');
  assert.match(markdown(joined(), { breaks: true }), /<p>First<br>Second<br>Third<\/p>/);
  openStreamNote(); assert.equal(S.snote.text, 'First\nSecond\nThird');
  await type('First\nSecond\nThird');
  assert.deepEqual(notes(eng.db), { 'stream:1': 'First\nSecond\nThird' });
  assert.equal(env.sent('DELETE', /notes/).length, 2, 'the two others were removed');
  assert.equal(joined(), 'First\nSecond\nThird');
});

test('a joining save that stops after its first write loses no words: every old note shows once after a reload', async () => {
  const eng = engine({ notes: { 'stream:1': { text: 'First', w: 630, h: 32 }, 'stream:2': { text: 'Second', w: 630, h: 32 }, 'stream:3': { text: 'Third', w: 630, h: 32 } } }, 2);
  await pageLoad(eng);
  openStreamNote(); await type(S.snote.text);
  assert.equal(eng.db.notes['stream:1'].text, 'First\nSecond\nThird', 'the first write went through');
  assert.equal(Object.keys(eng.db.notes).length, 3, 'the others are still there');
  assert.match(S.snote.err, /database is locked/);
  await pageLoad(eng);
  assert.equal(joined(), 'First\nSecond\nThird', 'each old note once, none twice');
  openStreamNote(); await type(S.snote.text);
  assert.deepEqual(notes(eng.db), { 'stream:1': 'First\nSecond\nThird' });
  // A leftover that is a line of the first note is removed, not joined again; one that is not, is joined.
  assert.equal(joinStreamNotes(['A\nB\nC', 'B', 'D']), 'A\nB\nC\nD');
  assert.equal(joinStreamNotes(['', 'Only']), 'Only');
});

test('the note is left alone by card notes and undo; stream notes never show under a card', async () => {
  const eng = engine({ notes: { 'stream:1': { text: 'About the stream', w: 320, h: 160 }, P: { text: 'About P', w: 420, h: 32 } }, cards: { P: { x: 10, y: 10, w: 420, h: 80 } } });
  await pageLoad(eng);
  const l = savedLayout(SCOPE);
  assert.deepEqual(l.notes, { 'o:P': 'About P' }, 'only the outcome note reaches the cards');
  assert.equal(viewOf({ notes: { 'stream:1': { text: 'x' } } }).notes['o:stream:1'], undefined);
  assert.equal(isStreamNote('stream:3') && !isStreamNote('P') && !isStreamNote('stream:x'), true);
  assert.equal(nextStreamNoteId({ 'stream:2': {}, P: {} }), 'stream:3');
  openNote('o:P'); keepNote({ dataset: { note: 'o:P' }, value: 'Changed', closest: () => null }); await settle();
  assert.equal(eng.db.notes.P.text, 'Changed');
  assert.equal(eng.db.notes['stream:1'].text, 'About the stream');
  rememberLayout(SCOPE);
  openStreamNote(); await type('Later words');
  const top = S.garr.undo.at(-1);
  assert.equal(top.touched?.has('notes/stream:1') ?? false, false, 'no entry for the undo list');
  restoreLayout(WS, top.snap, new Set(['cards/P'])); await settle();
  assert.equal(eng.db.notes['stream:1'].text, 'Later words');
  assert.equal(hasLayout(SCOPE), true);
});

test('a note saved in another window shows by itself, and never replaces the text being typed', async () => {
  const eng = engine({ notes: { 'stream:1': { text: 'Mine', w: 320, h: 160 } } });
  await pageLoad(eng);
  openStreamNote(); S.snote.text = 'Mine, and more typed here';
  eng.db.notes['stream:1'].text = 'Theirs'; delete S.layouts[WS]; await ensureLayout(WS, true); await settle();
  assert.equal(joined(), 'Theirs', 'the reading text follows the engine');
  assert.equal(card(view()).match(/<textarea[^>]*>([^<]*)<\/textarea>/)[1], 'Mine, and more typed here', 'the typed text stays');
  S.snote = null;
  assert.match(card(view()), /Theirs/);
});

test('switching work streams: text typed in one is never shown in the other', async () => {
  const eng = engine();
  await pageLoad(eng);
  openStreamNote(); S.snote.text = 'Typed in w1';
  S.r = { ...S.r, ws: 'w2' };
  const other = { text: '', edit: S.snote?.ws === 'w2' ? S.snote : null }; // the view of draw.js streamNotesView
  assert.doesNotMatch(card(other), /Typed in w1/);
  assert.equal(S.snote.ws, WS, 'it stays tied to its own work stream until it is saved there');
});

test('the card is drawn by the page renderer: a header, two paragraphs, a single new line, a list and a link; raw HTML and javascript: never run; reports are unchanged', () => {
  const src = '# Title\n\nFirst paragraph\nsecond line\n\nSecond **bold** and *italic*\n\n- one\n- two\n\n[site](https://example.com) and [bad](javascript:alert(1)) <script>alert(1)</script> <img src=x onerror=alert(1)>';
  const html = markdown(src, { breaks: true });
  assert.match(html, /<h2>Title<\/h2>/);
  assert.match(html, /<p>First paragraph<br>second line<\/p>/);
  assert.match(html, /<p>Second <strong>bold<\/strong> and <em>italic<\/em><\/p>/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<a href="https:\/\/example.com" target="_blank" rel="noopener noreferrer">site<\/a>/);
  assert.doesNotMatch(html, /href="javascript|<script|<img/);
  assert.match(html, /&lt;script&gt;/);
  assert.equal((html.match(/<p>/g) ?? []).length, 3);
  // A report draws as before: single new lines join.
  assert.match(markdown(src), /<p>First paragraph second line<\/p>/);
  assert.equal(markdown(src), markdown(src, {}), 'the option is off by default');
  // The same text opens again as raw text.
  const open = card({ text: src, edit: { text: src } });
  assert.match(open, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(open, /<script/);
  assert.match(open, /# Title\n\nFirst paragraph\nsecond line/);
});
