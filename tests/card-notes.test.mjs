// A note under an outcome card of a work stream's graph: at most 80 characters, always shown, moved with its card, edited by a
// double click, removed when its text is cleared, wrapped to the card's width with its text never cut. Kept in the engine with
// the layout (PUT and DELETE /api/streams/:id/layout/notes/:outcome).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { makeEnv } = await import('./fe-env.mjs');
const { S } = await import('../web/core/store.js');
const { attachInput } = await import('../web/graph/input.js');
const { savedLayout } = await import('../web/core/model.js');
const { ensureLayout } = await import('../web/ctl/layout.js');
const { openNote, keepNote, arrangeMove } = await import('../web/ctl/graph.js');
const { dispatcher } = await import('../web/core/dispatch.js');
const { noteText, NOTE_MAX } = await import('../web/model/stream-layout.js');
const { drawGraph, graphCardHtml } = await import('../web/graph/render.js');
const { graphState } = await import('../web/graph/camera.js');
const { setHtml } = await import('../web/core/mount.js');
const { arrangeOf } = await import('../web/draw.js');

const WS = 'w1', SCOPE = `all:${WS}:open`;
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };

// The engine's layout store for one work stream.
function engine(start = {}) {
  const db = { cards: {}, frames: {}, notes: {}, ...structuredClone(start) };
  const routes = new Proxy({}, { get(_, key) {
    const m = /^(GET|PUT|DELETE) streams\/w1\/layout(?:\/(cards|frames|notes)\/([^/?]+))?$/.exec(key);
    if (!m) return undefined;
    const [, method, kind, item] = m;
    if (method === 'GET' && !kind) return () => ({ stream: WS, ...structuredClone(db) });
    if (!kind) return undefined;
    return body => { if (method === 'PUT') db[kind][decodeURIComponent(item)] = body; else delete db[kind][decodeURIComponent(item)]; return { stream: WS, ...structuredClone(db) }; };
  } });
  return { db, routes };
}
async function pageLoad(eng) {
  const env = makeEnv(eng.routes);
  S.r = { view: 'graph', id: null, ws: WS, tab: null, ticket: null, filter: 'open' };
  S.gfilter = 'open';
  await ensureLayout(WS); await settle();
  return env;
}
// The text box the page draws while a note is typed: its card is measured for the size the engine keeps.
const box = (id, value) => ({ dataset: { note: id }, value, closest: sel => (sel === '.gn' ? { offsetWidth: 630 } : { offsetHeight: 40 }) });
const type = (id, value) => keepNote(box(id, value));
const pressAdd = id => dispatcher.dispatch('click', { target: { closest: sel => (sel === '[data-act]' ? { dataset: { act: 'cnote', id }, tagName: 'BUTTON' } : null) }, preventDefault() {}, stopPropagation() {} });

test('adding a note: Add a note opens it for typing, Enter keeps it in the engine, and the card shows it', async () => {
  const eng = engine();
  const env = await pageLoad(eng);
  pressAdd('o:P');
  assert.equal(S.cnote, 'o:P', 'the note is open for typing under the card');
  assert.equal(arrangeOf(SCOPE).note, 'o:P');
  type('o:P', 'Wait for the sandbox keys');
  assert.equal(S.cnote, null, 'typing ends');
  assert.deepEqual(savedLayout(SCOPE).notes, { 'o:P': 'Wait for the sandbox keys' }, 'shown at once');
  await settle();
  assert.deepEqual(env.sent('PUT', /^streams\/w1\/layout\/notes\/P$/).map(c => c.body), [{ text: 'Wait for the sandbox keys', w: 420, h: 40 }]);
  assert.deepEqual(eng.db.notes.P.text, 'Wait for the sandbox keys');
  const card = graphCardHtml({ id: 'o:P', kind: 'outcome', key: 'P', stage: 'new', card: { id: 'P', title: 'P' } }, false, { text: 'Wait for the sandbox keys', can: true });
  assert.match(card, /<div class="gnote ts-M" data-note="o:P" title="Double-click to edit the note\. Clear it to remove it\.">Wait for the sandbox keys<\/div><span class="tsz"[^]*<\/span><\/div>$/, 'the note always shows, as the last part of its card, with its S M L XL picker');
});

test('editing a note: a double click opens it with its text, and the new text replaces the old', async () => {
  const eng = engine({ notes: { P: { text: 'Old words', w: 420, h: 32 } } });
  const env = await pageLoad(eng);
  assert.deepEqual(savedLayout(SCOPE).notes, { 'o:P': 'Old words' }, 'a note kept in the engine is drawn on the next load');
  S.cnote = null; dispatcher.call('graph:note', 'o:P');
  assert.equal(S.cnote, 'o:P');
  const html = graphCardHtml({ id: 'o:P', kind: 'outcome', key: 'P', stage: 'new', card: { id: 'P', title: 'P' } }, false, { text: 'Old words', edit: true, can: true });
  assert.match(html, /<textarea class="gnote-in" data-note="o:P" maxlength="80"[^>]*>Old words<\/textarea>/, 'typed in place, starting from its text');
  type('o:P', 'New words');
  await settle();
  assert.equal(eng.db.notes.P.text, 'New words');
  type('o:P', 'Again'); // the box is shut: a second keep (Enter, then the click away) writes nothing more
  assert.equal(env.sent('PUT', /notes\/P$/).length, 1);
  S.cnote = 'o:P'; type('o:P', 'New words'); await settle();
  assert.equal(env.sent('PUT', /notes\/P$/).length, 1, 'the same text is not sent again');
});

test('a note holds at most 80 characters: the box stops at 80 and the page never sends more', async () => {
  assert.equal(NOTE_MAX, 80);
  const long = 'a'.repeat(100);
  assert.equal(noteText(long).length, 80);
  assert.equal([...noteText('😀'.repeat(90))].length, 80, 'counted as the engine counts, so an emoji is one');
  assert.equal(noteText('  two\n lines \t here '), 'two lines here', 'one line, its spaces evened');
  const eng = engine();
  await pageLoad(eng);
  openNote('o:P'); type('o:P', long); await settle();
  assert.equal(eng.db.notes.P.text, 'a'.repeat(80));
});

test('clearing a note\'s text removes it', async () => {
  const eng = engine({ notes: { P: { text: 'Gone soon', w: 420, h: 32 } } });
  const env = await pageLoad(eng);
  openNote('o:P'); type('o:P', '   ');
  assert.deepEqual(savedLayout(SCOPE).notes, {}, 'gone at once');
  await settle();
  assert.equal(env.sent('DELETE', /^streams\/w1\/layout\/notes\/P$/).length, 1);
  assert.equal(eng.db.notes.P, undefined);
  openNote('o:Q'); type('o:Q', ''); await settle();
  assert.equal(env.sent('DELETE', /notes\/Q$/).length, 0, 'an empty note on a card with none writes nothing');
});

test('only a work stream\'s graph keeps notes; other graphs show no Add a note', async () => {
  await pageLoad(engine());
  S.r = { ...S.r, ws: null };
  assert.equal(arrangeOf('all::open').noted, false);
  openNote('o:P');
  const html = graphCardHtml({ id: 'o:P', kind: 'outcome', key: 'P', stage: 'new', card: { id: 'P', title: 'P' } }, false, { text: '', can: false });
  assert.doesNotMatch(html, /gnote/);
  assert.match(graphCardHtml({ id: 'o:P', kind: 'outcome', key: 'P', stage: 'new', card: { id: 'P', title: 'P' } }, false, { text: '', can: true }), /<button type="button" class="gnote add" data-act="cnote" data-id="o:P">Add a note<\/button>/);
});

// ---- Drawn on the canvas ----------------------------------------------------------------------------------------------------------
const d = dom.document, root = d.getElementById('root');
function mount(scope) {
  setHtml(root, '<div class="gcanvas" id="graph-canvas" data-own></div>');
  const c = d.getElementById('graph-canvas');
  Object.defineProperty(c, 'clientWidth', { value: 900, configurable: true }); Object.defineProperty(c, 'clientHeight', { value: 600, configurable: true });
  graphState.scopes.delete(scope);
  return c;
}
const data = { nodes: [{ id: 'o:P', kind: 'outcome', key: 'P', stage: 'new', card: { id: 'P', title: 'P' } }], links: [] };

test('the note moves with its card: it is part of the card, wherever the card is put', () => {
  const c = mount('mv');
  const note = 'Try on an old phone first';
  drawGraph(root, data, { scope: 'mv', arrange: { saved: { 'o:P': [640, 480] }, frames: [], notes: { 'o:P': note }, noted: true } });
  const card = c.querySelector('.gn[data-id="o:P"]'), slip = c.querySelector('.gnote');
  assert.equal(slip.parentNode, card, 'the note sits inside its card');
  assert.deepEqual([card.style.left, card.style.top], ['640px', '480px']);
  drawGraph(root, data, { scope: 'mv', arrange: { saved: { 'o:P': [100, 60] }, frames: [], notes: { 'o:P': note }, noted: true } });
  const card2 = c.querySelector('.gn[data-id="o:P"]');
  assert.deepEqual([card2.style.left, card2.style.top], ['100px', '60px']);
  assert.equal(c.querySelector('.gnote').parentNode, card2, 'the note went with it');
  assert.equal(c.querySelector('.gnote').textContent, note);
});

test('a double click on a note edits it and does not open the card; on the card it still opens', () => {
  const c = mount('dbl');
  const got = [];
  drawGraph(root, data, { scope: 'dbl', onOpen: n => got.push(['open', n.id]), onNote: id => got.push(['note', id]), arrange: { saved: {}, frames: [], notes: { 'o:P': 'Hi' }, noted: true } });
  const fire = el => el.dispatchEvent(new dom.window.Event('dblclick', { bubbles: true }));
  fire(c.querySelector('.gnote'));
  fire(c.querySelector('.oc'));
  assert.deepEqual(got, [['note', 'o:P'], ['open', 'o:P']]);
});

test('a click on a note does not pick its card, so no pane covers the note; its double click edits it', () => {
  const c = mount('dbl2');
  const got = [];
  drawGraph(root, data, { scope: 'dbl2', onPick: n => got.push(['pick', n?.id]), onOpen: n => got.push(['open', n.id]), onNote: id => got.push(['note', id]), arrange: { saved: {}, frames: [], notes: { 'o:P': 'Hi' }, noted: true } });
  const fire = (el, t) => el.dispatchEvent(Object.assign(new dom.window.Event(t, { bubbles: true }), { button: 0, clientX: 5, clientY: 5 }));
  const slip = c.querySelector('.gnote');
  for (const t of ['pointerdown', 'pointerup', 'pointerdown', 'pointerup', 'dblclick']) fire(slip, t);
  assert.deepEqual(got, [['note', 'o:P']], 'the note opens for typing; the card is not picked or opened');
  const head = c.querySelector('.oc');
  for (const t of ['pointerdown', 'pointerup']) fire(head, t);
  assert.deepEqual(got.at(-1), ['pick', 'o:P'], 'a click on the card itself still picks it');
});

test('a note wraps to its card\'s width and grows taller; its text is never cut', () => {
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]*\.gnote[^{}]*)\{([^}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
  const slip = rules.find(([sel]) => sel === '.gn.ocn > .gnote')?.[1];
  assert.ok(slip, 'the note has its rule');
  assert.match(slip, /width:100%/, 'the card\'s width');
  assert.match(slip, /white-space:pre-wrap/); assert.match(slip, /overflow-wrap:anywhere/, 'a long word wraps too');
  for (const [sel, body] of rules) {
    assert.doesNotMatch(body, /line-clamp|text-overflow|overflow:hidden|max-height|(?<![-\w])height:/, `${sel} never cuts its text`);
  }
  const c = mount('wrap');
  const text = 'A note of eighty characters that wraps onto a second line under its outcome card';
  drawGraph(root, data, { scope: 'wrap', arrange: { saved: {}, frames: [], notes: { 'o:P': text.slice(0, 80) }, noted: true } });
  assert.equal(c.querySelector('.gnote').textContent, text.slice(0, 80), 'the whole text is in the slip');
});

test('the note under a moved card is kept when the card moves in Edit layout', async () => {
  const eng = engine({ notes: { P: { text: 'Stays', w: 420, h: 32 } } });
  await pageLoad(eng);
  S.garr = { scope: SCOPE, on: true, undo: [] }; arrangeMove('o:P', [10, 20], { w: 420, h: 120 });
  await settle();
  assert.deepEqual(savedLayout(SCOPE).notes, { 'o:P': 'Stays' });
  assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [10, 20] });
});

test('Enter keeps the typed note and a click away keeps it too; Esc drops what was typed', async () => {
  await import('../web/ctl/keys.js');
  dispatcher.install(d);
  const eng = engine();
  await pageLoad(eng);
  const typed = value => {
    const c = mount('keys');
    S.cnote = 'o:P';
    drawGraph(root, data, { scope: 'keys', arrange: { saved: {}, frames: [], notes: {}, noted: true, note: 'o:P' } });
    const ta = c.querySelector('.gnote-in');
    ta.value = value;
    return ta;
  };
  const key = (el, k) => { const e = new dom.window.Event('keydown', { bubbles: true, cancelable: true }); e.key = k; el.dispatchEvent(e); return e; };
  const enter = key(typed('By Enter'), 'Enter');
  assert.equal(enter.defaultPrevented, true, 'Enter makes no new line');
  await settle();
  assert.equal(eng.db.notes.P.text, 'By Enter');
  typed('By a click away').dispatchEvent(new dom.window.Event('focusout', { bubbles: true }));
  await settle();
  assert.equal(eng.db.notes.P.text, 'By a click away');
  key(typed('Dropped'), 'Escape');
  assert.equal(S.cnote, null);
  await settle();
  assert.equal(eng.db.notes.P.text, 'By a click away', 'the kept note stays');
});

test('the demo keeps a work stream\'s layout and notes for the page, and refuses a note over 80 characters', async () => {
  const { currentFetch, useFetch, get, post } = await import('../web/core/api.js');
  const before = currentFetch();
  try {
    makeEnv();
    (await import('../web/demo.js')).installDemo();
    assert.deepEqual(await get('streams/w1/layout'), { stream: 'w1', cards: {}, frames: {}, notes: {} });
    assert.deepEqual((await post('streams/w1/layout/notes/P', { text: 'Hi', w: 420, h: 32 }, 'PUT')).notes, { P: { text: 'Hi', w: 420, h: 32 } });
    await assert.rejects(post('streams/w1/layout/notes/P', { text: 'a'.repeat(81), w: 420, h: 32 }, 'PUT'), e => e.status === 409);
    assert.deepEqual((await post('streams/w1/layout/notes/P', null, 'DELETE')).notes, {});
    await assert.rejects(post('streams/w1/layout/bad/P', { x: 1 }, 'PUT'), e => e.status === 404);
    await assert.rejects(post('streams/w1/layout/notes/P', {}, 'POST'), e => e.status === 404);
  } finally { useFetch(before); }
});

test('on the graph a card\'s lines open in its flow when the pointer comes onto the card, and stay shut when it comes onto the note from below', () => {
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.match(css, /\.gcanvas:not\(\.gmeasure\) \.gn\.ocn\.roomopen \.oc:not\(\.run\):not\(\.ci\):not\(\.review\) \.oc-rows:not\(\.kids\), \.gcanvas:not\(\.gmeasure\) \.gn\.ocn\.roomopen \.oc\.done \.oc-rows \{ display:grid; position:static;/, 'the lines take room in the card instead of lying over what is under it, and never while the card is measured at rest');
  assert.doesNotMatch(css, /\.gn\.ocn:hover \.oc[^{]*\.oc-rows[^{]*\{ display:grid/, 'a pointer on the note alone opens no lines, so the note never moves away under it');
  assert.match(css, /\.gn\.ocn > \.gnote\.add \{ position:absolute; top:100%;/, 'Add a note sits under the whole card, its open lines included');
  assert.match(css, /\.gn\.ocn > \.tsz \{ position:absolute; top:100%;/, 'so do a note\'s text sizes');
  // The pointer: onto the note first (lines stay shut), then onto the card (they open), back onto the note (they stay), then off the card.
  const L = {}, set = new Set(), cardEl = { dataset: { id: 'o:A' }, classList: { add: k => set.add(k), remove: k => set.delete(k), contains: k => set.has(k) } };
  const box = { addEventListener: (t, f) => (L[t] ??= []).push(f), classList: { contains: () => false }, querySelectorAll: () => (set.has('roomopen') ? [cardEl] : []) };
  box._g = { pos: new Map(), size: new Map(), light() {}, picked: () => null };
  attachInput(box);
  const part = oc => ({ closest: s => (s === '.gn' ? cardEl : s === '.oc' ? oc : null) }), note = part(null), body = part({});
  const over = target => L.pointerover.forEach(f => f({ target }));
  over(note); assert.equal(set.has('roomopen'), false, 'a pointer that comes onto the note from below opens no lines');
  over(body); assert.equal(set.has('roomopen'), true, 'onto the card: its lines open');
  over(note); assert.equal(set.has('roomopen'), true, 'down onto the note under them: they stay open');
  L.pointerout.forEach(f => f({ target: note, relatedTarget: { closest: () => null } }));
  assert.equal(set.has('roomopen'), false, 'off the card: they shut');
});
