// Cmd+Z on a work stream's graph: each frame, note, size or card change goes on one undo list, and each Cmd+Z takes one more back,
// written to the engine. Undoing a frame removal brings its cards back too. While a note is being typed, Cmd+Z is the text box's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv } from './fe-env.mjs';
import { S } from '../web/core/store.js';
import { ensureLayout } from '../web/ctl/layout.js';
import { newFrame, editFrame, removeFrame, nameFrame, arrangeMove, arrangeGroup, keepNote, undoGraph } from '../web/ctl/graph.js';
import { handleKey } from '../web/ctl/keys.js';
import { graphState } from '../web/graph/camera.js';
import { PAD } from '../web/model/frames.js';

const WS = 'w1', SCOPE = `all:${WS}:open`;
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };
const card = (x, y) => ({ x, y, w: 100, h: 50 });

// The engine's layout store for one work stream, with the engine's frame rules (src/layout.mjs): a write that breaks one is a 409
// carrying the stored layout, so a restore written in the wrong order shows as a refusal.
const box = r => ({ x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h });
const overlaps = (a, b) => { const p = box(a), q = box(b); return p.x1 < q.x2 && q.x1 < p.x2 && p.y1 < q.y2 && q.y1 < p.y2; };
function problems({ cards, frames }) {
  const out = [], ids = Object.keys(frames), home = {};
  ids.forEach((a, i) => ids.slice(i + 1).forEach(b => { if (overlaps(frames[a], frames[b])) out.push(`${a} overlaps ${b}`); }));
  for (const f of ids) for (const m of frames[f].members) { if (home[m]) out.push(`${m} in two frames`); home[m] = f; }
  for (const f of ids) {
    const held = frames[f].members.map(m => cards[m]).filter(Boolean).map(box);
    if (held.length && (frames[f].w < Math.max(...held.map(b => b.x2)) - Math.min(...held.map(b => b.x1)) || frames[f].h < Math.max(...held.map(b => b.y2)) - Math.min(...held.map(b => b.y1)))) out.push(`${f} too small`);
  }
  return out;
}
function engine(start = {}) {
  const db = { cards: {}, frames: {}, notes: {}, ...structuredClone(start) }, order = [], refused = [];
  const routes = new Proxy({}, { get(_, key) {
    const m = /^(GET|PUT|DELETE) streams\/w1\/layout(?:\/(cards|frames|notes)\/([^/?]+))?$/.exec(key);
    if (!m) return undefined;
    const [, method, kind, raw] = m, item = decodeURIComponent(raw ?? '');
    if (method === 'GET' && !kind) return () => ({ stream: WS, ...structuredClone(db) });
    return body => {
      const next = { ...db, [kind]: { ...db[kind] } };
      if (method === 'PUT') next[kind][item] = body; else delete next[kind][item];
      const bad = problems(next);
      if (bad.length) { refused.push(...bad); return { status: 409, json: { error: bad.join('; '), details: { layout: { stream: WS, ...structuredClone(db) } } } }; }
      order.push(`${method} ${kind}/${item}`); db[kind] = next[kind];
      return { stream: WS, ...structuredClone(db) };
    };
  } });
  return { db, routes, order, refused };
}
// The work stream's graph with the cards drawn at these spots and these selected.
async function page(eng, spots, sel = []) {
  makeEnv(eng.routes);
  S.r = { view: 'graph', id: null, ws: WS, tab: null, ticket: null };
  S.layouts = {}; S.garr = { scope: null, on: false, undo: [] }; S.gundo = null; S.cnote = null;
  await ensureLayout(WS); await settle();
  const pos = new Map(Object.entries(spots).map(([k, [x, y]]) => [k, { x, y }]));
  graphState.cam = { pos, size: new Map([...pos.keys()].map(k => [k, { w: 100, h: 50 }])), box: { _sel: new Set(sel) }, st: { view: { x: 0, y: 0, k: 1 } } };
  eng.order.length = 0;
}
const at = (id, x, y) => graphState.cam.pos.set(id, { x, y }); // the canvas draws a card where the layout now keeps it
const state = eng => structuredClone({ cards: eng.db.cards, frames: eng.db.frames, notes: eng.db.notes });
const noteEl = (id, value) => ({ dataset: { note: id }, value, closest: () => null });

test('Cmd+Z takes back card moves, frame making, sizing, moving and naming, and notes, one step at a time, each written to the engine', async () => {
  const eng = engine({ cards: { A: card(0, 0), B: card(200, 0) } });
  await page(eng, { 'o:A': [0, 0], 'o:B': [200, 0] }, ['o:A', 'o:B']);
  const seen = [state(eng)], step = async f => { await f(); await settle(); seen.push(state(eng)); };
  await step(() => newFrame()); // a frame
  const fid = Object.keys(eng.db.frames)[0];
  await step(() => nameFrame(fid, 'Billing')); // its name
  await step(() => editFrame({ id: fid, rect: { x: -PAD, y: -PAD, w: 500, h: 200 } })); // its size
  await step(() => { editFrame({ id: fid, dx: 0, dy: 100 }); at('o:A', 0, 100); at('o:B', 200, 100); }); // its place, its cards with it
  await step(() => { S.cnote = 'o:A'; keepNote(noteEl('o:A', 'Ship first')); }); // a note
  await step(() => { S.cnote = 'o:A'; keepNote(noteEl('o:A', 'Ship last')); }); // the note changed
  await step(() => { S.garr = { ...S.garr, scope: SCOPE, on: true }; arrangeMove('o:B', [300, 120], { w: 100, h: 50 }); at('o:B', 300, 120); }); // a card moved in its frame
  await step(() => { S.garr = { ...S.garr, scope: null, on: false }; arrangeGroup(SCOPE, { 'o:A': [20, 110] }); at('o:A', 20, 110); }); // a group move, outside the mode
  assert.equal(S.garr.undo.length, seen.length - 1, 'one undo step for each change');
  assert.equal(eng.db.frames[fid].title, 'Billing'); assert.equal(eng.db.notes.A.text, 'Ship last');
  for (let i = seen.length - 2; i >= 0; i--) {
    eng.order.length = 0;
    assert.equal(undoGraph(), true, `undo ${i + 1} has a change to take back`);
    await settle();
    assert.ok(eng.order.length > 0, `undo ${i + 1} is written to the engine`);
    assert.deepEqual(state(eng), seen[i], `undo ${i + 1} puts back the layout from before that change`);
  }
  assert.deepEqual(eng.refused, [], 'no undo write breaks a frame rule');
  assert.equal(undoGraph(), false, 'nothing left: the key falls through');
});

test('undoing Remove frame brings the frame back with its cards, at their spots', async () => {
  const start = { cards: { A: card(0, 0), B: card(200, 0) }, frames: { F: { title: 'Billing', x: -PAD, y: -PAD, w: 300 + 2 * PAD, h: 50 + 2 * PAD, members: ['A', 'B'] } } };
  const eng = engine(start);
  await page(eng, { 'o:A': [0, 0], 'o:B': [200, 0] });
  removeFrame('F'); await settle();
  assert.deepEqual([Object.keys(eng.db.frames), Object.keys(eng.db.cards)], [[], ['A', 'B']], 'the frame went; its cards stay');
  delete eng.db.cards.A; delete eng.db.cards.B; // a frame's cards off the graph lose their spots once it is gone (ctl/layout.js)
  delete S.layouts[WS]; await ensureLayout(WS); await settle();
  eng.order.length = 0;
  assert.equal(undoGraph(), true); await settle();
  assert.deepEqual(state(eng), { ...start, notes: {} }, 'the frame and its cards are back');
  assert.deepEqual(eng.order, ['PUT cards/A', 'PUT cards/B', 'PUT frames/F'], 'the cards first, so the frame is never smaller than them');
  assert.deepEqual(eng.refused, []);
});

test('Cmd+Z takes back only this page\'s change: a note, card or frame another app or browser wrote since stays', async () => {
  const start = { cards: { A: card(0, 0), B: card(200, 0) }, frames: { F: { title: 'Billing', x: -PAD, y: -PAD, w: 300 + 2 * PAD, h: 50 + 2 * PAD, members: ['A', 'B'] } } };
  const eng = engine(start);
  await page(eng, { 'o:A': [0, 0], 'o:B': [200, 0] });
  removeFrame('F'); await settle();
  eng.db.notes.C = { text: 'From the browser', w: 100, h: 32 }; eng.db.cards.D = card(0, 400); // the other client's writes, read in
  delete S.layouts[WS]; await ensureLayout(WS); await settle();
  assert.equal(undoGraph(), true); await settle();
  assert.deepEqual(state(eng), { ...start, cards: { ...start.cards, D: card(0, 400) }, notes: { C: { text: 'From the browser', w: 100, h: 32 } } }, 'the frame is back; the other client\'s note and card stay');
  assert.deepEqual(eng.refused, []);
});

test('undoing a card dropped from one frame into another takes it out of the second before it goes back in the first', async () => {
  const start = { cards: { A: card(0, 0), B: card(0, 300) }, frames: {
    F: { title: 'F', x: -PAD, y: -PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['A'] },
    G: { title: 'G', x: -PAD, y: 300 - PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['B'] } } };
  const eng = engine(start);
  await page(eng, { 'o:A': [0, 0], 'o:B': [0, 300] });
  S.garr = { ...S.garr, scope: SCOPE, on: true };
  arrangeMove('o:A', [10, 310], { w: 100, h: 50 }); await settle();
  assert.deepEqual([eng.db.frames.F.members, eng.db.frames.G.members], [[], ['B', 'A']]);
  eng.order.length = 0;
  assert.equal(undoGraph(), true); await settle();
  assert.deepEqual(state(eng), { ...start, notes: {} });
  assert.deepEqual(eng.order, ['PUT frames/G', 'PUT cards/A', 'PUT frames/F']);
  assert.deepEqual(eng.refused, []);
});

test('while a note is being typed, Cmd+Z takes back typing only: the graph keeps its changes', async () => {
  const eng = engine({ cards: { A: card(0, 0) } });
  await page(eng, { 'o:A': [0, 0] });
  S.garr = { ...S.garr, scope: SCOPE, on: true }; arrangeMove('o:A', [0, 200], { w: 100, h: 50 }); S.garr = { ...S.garr, scope: null, on: false }; await settle();
  eng.order.length = 0;
  const box = { id: '', tagName: 'TEXTAREA', classList: { contains: c => c === 'gnote-in' }, closest: sel => (/textarea/.test(sel) ? box : null), matches: () => true };
  const e = { key: 'z', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, target: box, prevented: false, preventDefault() { this.prevented = true; } };
  handleKey(e); await settle();
  assert.equal(e.prevented, false, 'the text box undoes its own typing');
  assert.deepEqual([S.garr.undo.length, eng.order, eng.db.cards.A.y], [1, [], 200], 'the card move is still there to take back');
  const off = { ...e, target: { id: '', closest: () => null, matches: () => false }, prevented: false };
  handleKey(off); await settle();
  assert.equal(off.prevented, true, 'out of the note, Cmd+Z is the graph\'s');
  assert.deepEqual(eng.db.cards.A, card(0, 0));
});

test('ending the mode keeps its moves saved and on the undo list', async () => {
  const eng = engine({ cards: { A: card(0, 0) } });
  await page(eng, { 'o:A': [0, 0] });
  const { dispatcher } = await import('../web/core/dispatch.js');
  const click = act => dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act, scope: SCOPE } }) } });
  click('garr:on'); arrangeMove('o:A', [0, 200], { w: 100, h: 50 }); click('garr:off'); await settle();
  click('garr:on'); arrangeMove('o:A', [0, 400], { w: 100, h: 50 }); click('garr:off'); await settle();
  assert.equal(S.garr.on, false, 'the Save layout button ends the mode');
  assert.equal(eng.db.cards.A.y, 400, 'the move made in the mode stays saved');
  assert.equal(S.garr.undo.length, 2, 'both moves stay to take back');
  assert.equal(undoGraph(), true); await settle();
  assert.equal(eng.db.cards.A.y, 200);
  assert.equal(undoGraph(), true); await settle();
  assert.deepEqual(eng.db.cards.A, card(0, 0));
});

test('a frame moved far with its cards, and its undo, are kept by the engine: the frame never gets smaller than its cards on the way', async () => {
  const f = { title: 'Tight', x: -PAD, y: -PAD, w: 100 + 2 * PAD, h: 110 + 2 * PAD, members: ['A', 'B'] }; // no room to spare
  const eng = engine({ cards: { A: card(0, 0), B: card(0, 60) }, frames: { F: f } });
  await page(eng, { 'o:A': [0, 0], 'o:B': [0, 60] });
  editFrame({ id: 'F', dx: 0, dy: 400 }); await settle();
  assert.deepEqual(eng.refused, [], 'no write of the move breaks a frame rule');
  assert.deepEqual([eng.db.frames.F.y, eng.db.cards.A.y, eng.db.cards.B.y], [400 - PAD, 400, 460], 'the frame and its cards are at their new spots');
  assert.equal(eng.db.frames.F.h, f.h, 'and the frame has its own size again');
  at('o:A', 0, 400); at('o:B', 0, 460);
  assert.equal(undoGraph(), true); await settle();
  assert.deepEqual(eng.refused, [], 'no write of the undo breaks a frame rule');
  assert.deepEqual(state(eng), { cards: { A: card(0, 0), B: card(0, 60) }, frames: { F: f }, notes: {} }, 'the undo puts all of it back');
});
