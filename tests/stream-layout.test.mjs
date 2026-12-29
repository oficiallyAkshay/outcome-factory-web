// A work stream graph's layout lives in the engine (GET, PUT and DELETE /api/streams/:id/layout): each edit is saved as it is made,
// another page sees it on its next load, an old layout kept in this browser moves there once, and a refused edit reads it again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv } from './fe-env.mjs';
import { S } from '../web/core/store.js';
import { setJson, kept, KEYS } from '../web/core/persist.js';
import { savedLayout, hasLayout } from '../web/core/model.js';
import { ensureLayout, layoutChanged } from '../web/ctl/layout.js';
import { holdDraw, releaseDraw } from '../web/core/store.js';
import { arrangeMove, undoGraph } from '../web/ctl/graph.js';
import { dispatcher } from '../web/core/dispatch.js';
import { placeSaved, CARD_GAP, CARD } from '../web/graph/layout.js';
import { streamOf, toKept, fromKept } from '../web/model/stream-layout.js';
import { graphState } from '../web/graph/camera.js';
import { arrangeHtml } from '../web/views/graph-chrome.js';
import { LAYOUT_RETRY_MS, LAYOUT_WAIT_MS } from '../web/core/timing.js';

const WS = 'w1', SCOPE = `all:${WS}:open`;
const tick = () => new Promise(r => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 10; i++) await tick(); };

// The engine's layout store, shared by every page that loads against it: { cards, frames, notes } per stream.
function engine(start = {}) {
  const db = { cards: {}, frames: {}, notes: {}, ...structuredClone(start) };
  let refuse = null, failing = 0, down = false;
  const routes = new Proxy({}, { get(_, key) {
    const m = /^(GET|PUT|DELETE) streams\/([^/]+)\/layout(?:\/(cards|frames|notes)\/([^/?]+))?$/.exec(key);
    if (!m || decodeURIComponent(m[2]) !== WS) return undefined;
    const [, method, , kind, item] = m;
    if (method === 'GET' && !kind) return () => (down ? new TypeError('fetch failed') : { stream: WS, ...structuredClone(db) });
    if (!kind) return undefined;
    return body => {
      if (down) return new TypeError('fetch failed'); // the engine is not running
      if (failing) { failing--; return { status: 500, json: { error: 'database is locked' } }; } // its database refused the write
      if (refuse) { const why = refuse; refuse = null; return { status: 409, json: { error: why, code: 'layout_refused', details: { problems: [], layout: structuredClone(db) } } }; }
      if (method === 'PUT') db[kind][decodeURIComponent(item)] = body; else delete db[kind][decodeURIComponent(item)];
      return { stream: WS, ...structuredClone(db) };
    };
  } });
  return { db, routes, refuseNext: why => { refuse = why; }, failNext: (n = 1) => { failing = n; }, stop: () => { down = true; }, start: () => { down = false; } };
}
// One page load against the engine, on the work stream's graph.
async function pageLoad(eng) {
  const env = makeEnv(eng.routes);
  S.r = { view: 'graph', id: null, ws: WS, tab: null, ticket: null };
  await ensureLayout(WS); await settle();
  return env;
}
// The page draws a card 630 wide and the engine keeps it 420 wide, so a spot drawn at x 960 is kept at x 640 (model/stream-layout.js).
const move = (id, xy) => { S.garr = { scope: SCOPE, on: true, undo: [] }; arrangeMove(id, xy, { w: 630, h: 90 }); };

test('only the all-outcomes graph of one work stream keeps its layout in the engine', () => {
  assert.equal(streamOf('all:w1:open'), 'w1');
  assert.equal(streamOf('all::open'), null, 'All outcomes stays in this browser');
  assert.equal(streamOf('all:w1:open:nest'), null, 'the nested view stays in this browser');
  assert.equal(streamOf('plan:P'), null); assert.equal(streamOf('P'), null);
});

test('a move made in the app is seen in a browser on its next load, and a browser\'s move in the app', async () => {
  const eng = engine();
  let env = await pageLoad(eng); // the app
  move('o:P', [960, 480]);
  assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [960, 480] }, 'the page shows the move at once');
  await settle();
  assert.deepEqual(env.sent('PUT', /^streams\/w1\/layout\/cards\/P$/).map(c => c.body), [{ x: 640, y: 480, w: 420, h: 90 }], 'the move is saved as it is made, with no Save step');
  env = await pageLoad(eng); // a browser
  assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [960, 480] }, 'the browser draws the card where the app put it');
  move('o:Q', [80, 900]); await settle();
  env = await pageLoad(eng); // the app again, reloaded
  assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [960, 480], 'o:Q': [80, 900] }, 'the app sees the browser\'s move');
  assert.equal(kept(KEYS.layout(SCOPE)), null, 'nothing is kept in this browser');
});

test('an old layout kept in this browser moves to the engine once, only when the engine has none for that graph', async () => {
  const local = new Map(); globalThis.localStorage = { getItem: k => local.get(k) ?? null, setItem: (k, v) => local.set(k, String(v)), removeItem: k => local.delete(k), key: i => [...local.keys()][i] ?? null, get length() { return local.size; } };
  try {
    setJson(KEYS.layout(SCOPE), { 'o:P': [40, 80] });
    const full = engine({ cards: { Q: { x: 1, y: 2, w: 420, h: 80 } } });
    let env = await pageLoad(full);
    assert.equal(env.sent('PUT', /layout/).length, 0, 'the engine has a layout: nothing is moved');
    assert.deepEqual(savedLayout(SCOPE).saved, { 'o:Q': [1.5, 2] }, 'the engine\'s layout is drawn');
    assert.ok(local.has(KEYS.layout(SCOPE)), 'the old entry is left as it was');
    const empty = engine();
    env = await pageLoad(empty);
    assert.deepEqual(env.sent('PUT', /^streams\/w1\/layout\/cards\/P$/).map(c => c.body), [{ x: 40, y: 80, w: 420, h: 80 }], 'the old spot moves to the engine');
    assert.deepEqual(empty.db.cards, { P: { x: 40, y: 80, w: 420, h: 80 } });
    assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [60, 80] });
    assert.ok(!local.has(KEYS.layout(SCOPE)), 'the old entry leaves this browser');
    env = await pageLoad(empty);
    assert.equal(env.sent('PUT', /layout/).length, 0, 'the next load moves nothing again');
  } finally { delete globalThis.localStorage; }
});

test('a stub for another work stream you move on its graph keeps its spot in this browser, and Cmd+Z takes the move back', async () => {
  const local = new Map(); globalThis.localStorage = { getItem: k => local.get(k) ?? null, setItem: (k, v) => local.set(k, String(v)), removeItem: k => local.delete(k), key: i => [...local.keys()][i] ?? null, get length() { return local.size; } };
  try {
    const env = await pageLoad(engine({ cards: { P: { x: 0, y: 0, w: 420, h: 80 } } }));
    move('ws:other', [80, 900]); await settle();
    assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [0, 0], 'ws:other': [80, 900] }, 'the graph draws the stub where it was put');
    assert.deepEqual(env.sent('PUT', /layout/), [], 'the engine keeps outcome cards only: nothing is sent for the stub');
    assert.equal(undoGraph(), true); await settle();
    assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [0, 0] }, 'Cmd+Z puts the stub back in its automatic spot');
  } finally { delete globalThis.localStorage; }
});

test('Reset layout puts loose cards back and leaves frames, their cards and notes; Cmd+Z puts them back', async () => {
  const eng = engine({ cards: { P: { x: 640, y: 480, w: 420, h: 80 }, F: { x: 20, y: 20, w: 420, h: 80 } }, frames: { f1: { title: 'Kept', x: 0, y: 0, w: 500, h: 200, members: ['F'] } }, notes: { F: { text: 'mine', w: 100, h: 40 } } });
  const env = await pageLoad(eng);
  assert.equal(hasLayout(SCOPE), true, 'a moved loose card turns Reset layout on');
  S.garr = { scope: SCOPE, on: true, undo: [] };
  dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act: 'garr:reset', scope: SCOPE } }) } });
  await settle();
  assert.deepEqual(env.sent('DELETE', /layout/).map(c => c.path), ['streams/w1/layout/cards/P'], 'only the loose card is taken out');
  assert.deepEqual(Object.keys(eng.db.cards), ['F'], 'the framed card keeps its spot');
  assert.deepEqual(Object.keys(eng.db.frames), ['f1'], 'the frame stays'); assert.deepEqual(Object.keys(eng.db.notes), ['F'], 'the note stays');
  assert.equal(hasLayout(SCOPE), false, 'Reset layout turns off');
  assert.equal(undoGraph(), true); await settle();
  assert.deepEqual(eng.db.cards.P, { x: 640, y: 480, w: 420, h: 80 }, 'Cmd+Z writes the spot back');
});

test('a refused edit loads the layout the engine holds in place of the page\'s', async () => {
  const eng = engine({ cards: { P: { x: 0, y: 0, w: 420, h: 80 } } });
  await pageLoad(eng);
  eng.refuseNext('frame f1 overlaps frame f2');
  move('o:P', [900, 900]);
  assert.deepEqual(savedLayout(SCOPE).saved['o:P'], [900, 900], 'drawn at the drop first');
  await settle();
  assert.deepEqual(savedLayout(SCOPE).saved['o:P'], [0, 0], 'the refusal puts back what the engine holds');
});

test('a write the engine\'s database fails puts back the layout the engine keeps, says why, and sends no more of that edit', async () => {
  const eng = engine({ cards: { P: { x: 0, y: 0, w: 420, h: 80 } } });
  const env = await pageLoad(eng);
  eng.failNext(1);
  move('o:P', [900, 900]); move('o:Q', [40, 900]); // two writes on their way: the first fails
  assert.deepEqual(savedLayout(SCOPE).saved['o:Q'], [40, 900], 'drawn at the drop first');
  await settle();
  assert.equal(env.sent('PUT', /^streams\/w1\/layout\/cards\//).length, 1, 'the write queued behind the failed one is never sent');
  assert.deepEqual(eng.db.cards, { P: { x: 0, y: 0, w: 420, h: 80 } }, 'the engine keeps no part of it');
  assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [0, 0] }, 'the page draws what the engine keeps');
  assert.equal(S.linkErr, 'Could not save the layout: database is locked. The graph shows what it keeps.');
  move('o:P', [120, 80]); await settle();
  assert.deepEqual(eng.db.cards.P, { x: 80, y: 80, w: 420, h: 90 }, 'the next edit is saved as usual');
});

test('an engine that stops mid-edit leaves the page on the layout it last answered, never this browser\'s, and it is read again once the engine is back', async () => {
  const eng = engine({ frames: { f1: { title: 'Kept', x: 0, y: 0, w: 500, h: 200, members: ['F'] } }, cards: { F: { x: 20, y: 20, w: 420, h: 80 } } });
  const env = await pageLoad(eng);
  eng.stop();
  move('o:P', [900, 900]); await settle();
  assert.equal(S.linkErr, 'Could not save the layout: Outcome Factory is not answering. The graph shows what it keeps.');
  assert.equal(savedLayout(SCOPE).ws, WS, 'the graph still reads the engine\'s layout');
  assert.deepEqual(savedLayout(SCOPE).frames.map(f => f.id), ['f1'], 'its frame still shows');
  assert.equal(savedLayout(SCOPE).saved['o:P'], undefined, 'the move that was not saved is not drawn');
  eng.db.notes.F = { text: 'made while this page was away', w: 420, h: 32 };
  eng.start();
  await new Promise(r => setTimeout(r, LAYOUT_RETRY_MS * 2 + 100)); await settle();
  assert.ok(env.sent('GET', /^streams\/w1\/layout$/).length >= 3, 'read again until the engine answers');
  assert.equal(savedLayout(SCOPE).notes['o:F'], 'made while this page was away', 'the engine\'s layout is drawn once it is back');
});

test('a layout written elsewhere (the API, another window) shows on the open graph on the engine\'s layout event, with no reload', async () => {
  const eng = engine();
  const env = await pageLoad(eng);
  eng.db.cards.P = { x: 300, y: 200, w: 420, h: 80 }; // written through the API
  eng.db.notes.P = { text: 'from another window', w: 420, h: 32 };
  const t0 = Date.now();
  layoutChanged(WS); await settle();
  assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [450, 200] }, 'the card moves to the spot written elsewhere');
  assert.equal(savedLayout(SCOPE).notes['o:P'], 'from another window');
  assert.ok(Date.now() - t0 < 5000, 'within 5 seconds');
  assert.equal(env.sent('GET', /^streams\/w1\/layout$/).length, 2, 'one read on load, one on the event');
  layoutChanged(null); await settle();
  assert.equal(env.sent('GET', /^streams\/w1\/layout$/).length, 3, 'an event that names no work stream (the stream is back) reads each one shown');
});

test('a layout event during a drag or an unsent save waits until it is done, so nothing the person holds moves', async () => {
  const eng = engine({ cards: { P: { x: 0, y: 0, w: 420, h: 80 } } });
  const env = await pageLoad(eng);
  holdDraw(); // the pointer is down: a drag
  eng.db.cards.P = { x: 500, y: 500, w: 420, h: 80 };
  layoutChanged(WS); await settle();
  assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [0, 0] }, 'the card being dragged stays with the person');
  assert.equal(env.sent('GET', /^streams\/w1\/layout$/).length, 1, 'nothing is read during the drag');
  releaseDraw();
  await new Promise(r => setTimeout(r, LAYOUT_WAIT_MS * 2)); await settle();
  assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [750, 500] }, 'after the drop the graph shows the engine\'s layout');
  // A move of this page's own still on its way: the read waits for its answer, so the move never flicks back.
  eng.db.cards.Q = { x: 40, y: 900, w: 420, h: 80 };
  move('o:P', [640, 480]); layoutChanged(WS);
  assert.deepEqual(savedLayout(SCOPE).saved['o:P'], [640, 480]);
  await settle(); await new Promise(r => setTimeout(r, LAYOUT_WAIT_MS * 2)); await settle();
  assert.deepEqual(savedLayout(SCOPE).saved, { 'o:P': [640, 480], 'o:Q': [60, 900] }, 'its own move and the other write both show');
});

test('an engine with no layout route keeps the layout in this browser, as before', async () => {
  makeEnv({});
  S.r = { view: 'graph', id: null, ws: WS, tab: null, ticket: null };
  await ensureLayout(WS); await settle();
  assert.equal(S.layouts[WS], null);
  assert.equal(savedLayout(SCOPE).ws, null);
});

test('the Save layout button ends the mode with no write of its own, and the moves stay in the engine', async () => {
  const on = arrangeHtml({ scope: SCOPE, on: true, has: true });
  assert.match(on, /data-act="garr:reset"[^>]*>Reset layout/);
  assert.match(on, /data-act="garr:off"[^>]*>Save layout</);
  const eng = engine({ cards: { P: { x: 640, y: 480, w: 420, h: 80 } } });
  const env = await pageLoad(eng);
  const act = a => dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act: a, scope: SCOPE } }) } });
  act('garr:on'); arrangeMove('o:Q', [120, 900], { w: 630, h: 90 }); await settle();
  const writes = env.sent('PUT', /layout/).length + env.sent('DELETE', /layout/).length;
  act('garr:off'); await settle();
  assert.equal(env.sent('PUT', /layout/).length + env.sent('DELETE', /layout/).length, writes, 'ending the mode stores no second copy: each move was saved as it was made');
  assert.equal(S.garr.on, false);
  assert.deepEqual(eng.db.cards, { P: { x: 640, y: 480, w: 420, h: 80 }, Q: { x: 80, y: 900, w: 420, h: 90 } }, 'the move made in the mode stays in the engine');
});

test('the page stretches a kept layout to its wider cards and keeps it back in the same units, so nothing that stood clear meets', () => {
  const drawn = fromKept({ A: { x: 40, y: 10, w: 420, h: 90 }, B: { x: 500, y: 10, w: 420, h: 90 } }, CARD.outcome);
  assert.deepEqual(drawn, { A: { x: 60, y: 10, w: CARD.outcome, h: 90 }, B: { x: 750, y: 10, w: CARD.outcome, h: 90 } });
  assert.deepEqual(toKept(drawn.B, CARD.outcome), { x: 500, y: 10, w: 420, h: 90 });
  for (let x = -80; x < 80; x += 8) for (let w = 200; w < 240; w += 8) { // two frames edge to edge, at every grid step
    const a = toKept({ x, w }, CARD.outcome), b = toKept({ x: x + w, w }, CARD.outcome);
    assert.ok(a.x + a.w <= b.x + 1e-9, `frames at ${x}, ${w} wide, do not overlap once kept`);
    assert.deepEqual(fromKept({ a }, CARD.outcome).a, { x, w }, 'and come back where they were');
  }
});

// ---- Where each card is drawn ----------------------------------------------------------------------------------------------------
const size = new Map(['A', 'B', 'N'].map(id => [id, { w: 100, h: 50 }]));
const frame = { x: 0, y: 0, w: 300, h: 200, members: ['A'] };

test('a card that comes back to a frame still there returns to its stored spot in it', () => {
  const pos = new Map([['A', { x: 600, y: 600 }]]);
  assert.deepEqual(placeSaved(pos, size, { saved: { A: [20, 30] }, frames: [frame] }).get('A'), { x: 20, y: 30 });
});

test('a card opened taller than its frame keeps its stored spot, and so does the frame-mate it now covers', () => {
  const pos = new Map([['A', { x: 600, y: 600 }], ['B', { x: 900, y: 0 }]]), tall = new Map([...size, ['A', { w: 100, h: 400 }]]);
  const out = placeSaved(pos, tall, { saved: { A: [20, 30], B: [20, 110] }, frames: [{ ...frame, members: ['A', 'B'] }] });
  assert.deepEqual([out.get('A'), out.get('B')], [{ x: 20, y: 30 }, { x: 20, y: 110 }], 'makeRoom then grows the frame and moves B down');
});

test('a card that comes back to a spot no longer clear takes its automatic spot', () => {
  const pos = new Map([['A', { x: 600, y: 600 }], ['B', { x: 900, y: 0 }]]);
  const out = placeSaved(pos, size, { saved: { B: [20, 30] }, frames: [frame] });
  assert.equal(out.has('B'), false, 'a loose card\'s spot now on a frame: the automatic spot');
  const two = placeSaved(new Map([['A', { x: 600, y: 0 }], ['B', { x: 900, y: 0 }]]), size, { saved: { A: [20, 30], B: [40, 40] }, frames: [] });
  assert.deepEqual([two.get('A'), two.has('B')], [{ x: 20, y: 30 }, false], 'a spot another stored card holds: the automatic spot');
});

test('a card whose frame is gone comes back in its automatic spot', async () => {
  const eng = engine({ cards: { A: { x: 20, y: 30, w: 420, h: 80 } }, frames: { f1: { title: 'Kept', x: 0, y: 0, w: 500, h: 200, members: ['A'] } } });
  const env = await pageLoad(eng); // A is off the graph (done and hidden, say)
  delete eng.db.frames.f1; // the frame is taken away
  move('o:B', [900, 0]); await settle(); // the next answer from the engine shows it gone
  assert.deepEqual(env.sent('DELETE', /layout/).map(c => c.path), ['streams/w1/layout/cards/A'], 'its stored spot is taken out');
  assert.equal(savedLayout(SCOPE).saved['o:A'], undefined, 'so it comes back where the flow puts it');
  const pos = new Map([['A', { x: 600, y: 0 }]]);
  assert.equal(placeSaved(pos, size, savedLayout(SCOPE)).has('A'), false, 'drawn in its automatic spot');
});

test('a new outcome lands in its automatic spot, clear of every frame', () => {
  const frames = [frame, { x: 0, y: 220, w: 300, h: 100, members: [] }]; // an empty frame stays
  const pos = new Map([['N', { x: 50, y: 40 }]]);
  const p = placeSaved(pos, size, { saved: {}, frames }).get('N');
  assert.deepEqual(p, { x: 50, y: 220 + 100 + CARD_GAP }, 'moved down below both frames it fell on');
  const clear = placeSaved(new Map([['N', { x: 600, y: 40 }]]), size, { saved: {}, frames });
  assert.equal(clear.has('N'), false, 'a spot already clear stays the automatic one');
});

// The plain #/graph address settles on its work stream only once the outcomes are read, so its graph is drawn before the stream's
// layout comes back, on the automatic spots. The first view must wait for the real spots, or it opens away from the running card.
test('the first read of a work stream\'s layout drops that graph\'s first view, so it opens on the work where the cards really are', async () => {
  const eng = engine({ cards: { P: { x: 0, y: 2000, w: 420, h: 90 } } });
  makeEnv(eng.routes);
  S.r = { view: 'graph', id: null, ws: WS, tab: null, ticket: null };
  const other = 'all:w2:open';
  graphState.scopes.set(SCOPE, { view: { x: 0, y: 0, k: 1 }, fit: false });
  graphState.scopes.set(other, { view: { x: 5, y: 5, k: 1 }, fit: false });
  await ensureLayout(WS); await settle();
  assert.equal(graphState.scopes.get(SCOPE).view, null, 'the view fixed on the automatic spots is dropped');
  assert.equal(graphState.scopes.get(SCOPE).fit, false, 'the next first view keeps card text at its real size');
  assert.deepEqual(graphState.scopes.get(other).view, { x: 5, y: 5, k: 1 }, 'another work stream keeps its view');
  graphState.scopes.get(SCOPE).view = { x: 9, y: 9, k: 1 }; // the person pans after the first view
  layoutChanged(WS); await settle();
  assert.deepEqual(graphState.scopes.get(SCOPE).view, { x: 9, y: 9, k: 1 }, 'a later read keeps where the person is');
});
