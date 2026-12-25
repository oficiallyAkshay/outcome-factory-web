// A frame's name and a card's note each have a text size, S, M, L or XL, and new text starts at M. At every zoom down to the
// smallest the graph allows, S shows at least 11px on screen and XL at least 18px. A frame's name wraps to its frame's width and
// grows taller; its text is never cut. The size is kept in the engine with the frame or note; the sizes an older page kept in this browser move
// there once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FIT_MIN, zoomView } from '../web/graph/camera.js';
import { userFrameHtml, noteHtml } from '../web/graph/render.js';
import { TEXT_SIZES, textSize, storedFrame, viewOf } from '../web/model/stream-layout.js';
import { makeEnv } from './fe-env.mjs';
import { S } from '../web/core/store.js';
import { savedLayout } from '../web/core/model.js';
import { ensureLayout, writeNote } from '../web/ctl/layout.js';
import { sizeFrame, sizeNote, nameFrame, undoGraph } from '../web/ctl/graph.js';

const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = sel => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1].split(',').map(s => s.trim()).includes(sel)).map(m => m[2]).join(';');
const prop = (body, p) => [...body.matchAll(new RegExp(`(?:^|[;\\s])${p}:([^;}]+)`, 'g'))].map(m => m[1].trim()).at(-1);
// The font size the browser shows on screen for text of size `sz` in the element `sel`, at zoom k (the canvas scales the world by k
// and sets --gk to k: camera.js apply). Reads the element's font-size and the size class's tokens, and works out max() and calc().
function onScreen(sel, sz, k) {
  const vars = { ...Object.fromEntries([...rules(`.ts-${sz}`).matchAll(/(--[\w-]+):([^;]+)/g)].map(m => [m[1], m[2].trim()])) };
  const px = expr => {
    expr = expr.trim();
    let m;
    if ((m = /^max\((.+)\)$/.exec(expr))) return Math.max(...split(m[1]).map(px));
    if ((m = /^calc\((.+)\)$/.exec(expr))) return split(m[1], '/').map(px).reduce((a, b) => a / b);
    if ((m = /^var\((--gk)(?:,\s*[\d.]+)?\)$/.exec(expr))) return k;
    if ((m = /^var\((--[\w-]+)\)$/.exec(expr))) { assert.ok(vars[m[1]], `${m[1]} is set by .ts-${sz}`); return px(vars[m[1]]); }
    if ((m = /^([\d.]+)px$/.exec(expr))) return Number(m[1]);
    if ((m = /^[\d.]+$/.exec(expr))) return Number(expr);
    throw new Error(`cannot read ${expr}`);
  };
  const fs = prop(rules(sel), 'font-size');
  assert.ok(fs, `${sel} sets its font-size`);
  return px(fs) * k;
}
// Top-level parts of an expression split on `sep` (a comma, or a slash in calc), brackets kept whole.
function split(s, sep = ',') {
  const out = []; let depth = 0, cur = '';
  for (const ch of s) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === sep && !depth) { out.push(cur); cur = ''; } else cur += ch; }
  return [...out, cur];
}

// ---- Readable at every zoom ---------------------------------------------------------------------------------------------------
test('the smallest zoom the graph allows is FIT_MIN, by scrolling as well as by Fit', () => {
  assert.equal(zoomView({ x: 0, y: 0, k: 0.3 }, 0, 0, 10000).k, FIT_MIN);
});
for (const sel of ['.gfr-tw', '.gn.ocn > .gnote']) {
  test(`${sel}: at the smallest zoom S shows at least 11px on screen and XL at least 18px; each size is bigger than the one before`, () => {
    const at = sz => onScreen(sel, sz, FIT_MIN);
    assert.ok(at('S') >= 11, `S is ${at('S')}px on screen at ${FIT_MIN * 100}%`);
    assert.ok(at('XL') >= 18, `XL is ${at('XL')}px on screen at ${FIT_MIN * 100}%`);
    for (const k of [FIT_MIN, 0.5, 1, 1.6]) {
      const px = TEXT_SIZES.map(sz => onScreen(sel, sz, k));
      assert.ok(px[0] >= 11 && px[3] >= 18, `S ${px[0]}px and XL ${px[3]}px at ${k * 100}%`);
      for (let i = 1; i < px.length; i++) assert.ok(px[i] > px[i - 1], `${TEXT_SIZES[i]} is bigger than ${TEXT_SIZES[i - 1]} at ${k * 100}%`);
    }
    assert.equal(onScreen(sel, 'M', 1), 14, 'M is 14px at 100%');
  });
}

// ---- A frame's name wraps ---------------------------------------------------------------------------------------------------
const LONG = 'Billing, invoices, refunds, the tax report for every region and the year-end close with the auditors';
test('a long frame name wraps to the frame\'s width and grows taller, with no text cut', () => {
  const html = userFrameHtml({ id: 'F', title: LONG, x: 0, y: 0, w: 200, h: 120, members: [] }, false);
  assert.match(html, /<textarea class="gfr-t"[^>]*>Billing, invoices, refunds, the tax report for every region and the year-end close with the auditors<\/textarea>/, 'the whole name, in a box that wraps');
  assert.doesNotMatch(html, /<input[^>]*gfr-t/, 'never a one-line input, which cuts a long name');
  assert.match(html, new RegExp(`class="gfr-tw ts-M" data-v="${LONG}"`), 'its sizer holds the whole name');
  // The head spans the frame's width and sits on its top edge, so more lines grow it upward, never over the cards.
  const head = rules('.gfr-head');
  assert.equal(prop(head, 'left'), '0'); assert.equal(prop(head, 'right'), '0'); assert.equal(prop(head, 'bottom'), '100%');
  // The sizer is a grid whose hidden copy of the name wraps as the box does, so the box is always as tall as its lines.
  const tw = rules('.gfr-tw'), copy = rules('.gfr-tw::after'), box = rules('.gfr-t');
  assert.equal(prop(tw, 'display'), 'grid'); assert.equal(prop(tw, 'min-width'), '0');
  assert.match(prop(copy, 'content'), /attr\(data-v\)/);
  for (const body of [copy, box]) { assert.equal(prop(body, 'white-space'), 'pre-wrap'); assert.equal(prop(body, 'overflow-wrap'), 'anywhere'); }
  for (const body of [tw, copy, box, head]) {
    assert.notEqual(prop(body, 'white-space'), 'nowrap'); assert.equal(prop(body, 'text-overflow'), undefined);
    assert.equal(prop(body, 'height'), undefined, 'no fixed height'); assert.equal(prop(body, 'max-height'), undefined);
  }
  for (const body of [copy, box]) assert.equal(prop(body, 'grid-area'), '1/1', 'box and copy share one cell');
});

// ---- New text starts at M; the size is kept in the engine -------------------------------------------------------------------
test('new text starts at M, and a frame is sent to the engine with its size', () => {
  assert.equal(textSize(undefined), 'M'); assert.equal(textSize('XXL'), 'M'); assert.equal(textSize('XL'), 'XL');
  assert.match(userFrameHtml({ id: 'F', title: '', x: 0, y: 0, w: 200, h: 120, members: [] }, false), /gfr-tw ts-M/);
  assert.match(noteHtml('o:P', { text: 'Wait for keys', can: true }), /class="gnote ts-M"/);
  assert.match(noteHtml('o:P', { text: 'Wait for keys', can: true, size: 'XL' }), /class="gnote ts-XL"/);
  const f = { id: 'F', title: 'T', x: 0, y: 0, w: 10, h: 10, members: ['o:A'] };
  assert.equal(storedFrame({ ...f, size: 'L' }).size, 'L'); assert.equal('size' in storedFrame({ ...f, size: 'M' }), false, 'M is the engine\'s default');
  const v = viewOf({ frames: { F: { ...f, size: 'XL' }, G: f }, notes: { A: { text: 'x', size: 'S' }, B: { text: 'y' } } });
  assert.deepEqual(v.noteSizes, { 'o:A': 'S', 'o:B': 'M' }); assert.deepEqual(v.frames.map(x => x.size), ['XL', 'M']);
});

const WS = 'w1', SCOPE = `all:${WS}:open`;
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };
// A fake engine that keeps one work stream's layout as the real one does: it answers each frame and note with its size, M when none is kept.
function engine(start = {}) {
  const db = { cards: {}, frames: {}, notes: {}, ...structuredClone(start) }, eng = { db, failing: 0, writes: [] };
  const sized = m => Object.fromEntries(Object.entries(m).map(([id, v]) => [id, { ...v, size: v.size ?? 'M' }]));
  const answer = () => ({ stream: WS, cards: structuredClone(db.cards), frames: sized(structuredClone(db.frames)), notes: sized(structuredClone(db.notes)) });
  eng.routes = new Proxy({}, { get(_, key) {
    const m = /^(GET|PUT|DELETE) streams\/w1\/layout(?:\/(cards|frames|notes)\/([^/?]+))?$/.exec(key);
    if (!m) return undefined;
    const [, method, kind, item] = m;
    if (method === 'GET' && !kind) return () => answer();
    return body => {
      if (eng.failing) { eng.failing--; return { status: 500, json: { error: 'database is locked' } }; }
      eng.writes.push(`${method} ${kind}/${item}`);
      if (method === 'PUT') db[kind][item] = body; else delete db[kind][item];
      return answer();
    };
  } });
  return eng;
}
// A fresh page on this engine: nothing kept from the page before but this browser's storage.
function page(eng, local = new Map()) {
  makeEnv(eng.routes);
  globalThis.localStorage = { getItem: k => local.get(k) ?? null, setItem: (k, v) => local.set(k, String(v)), removeItem: k => local.delete(k), key: i => [...local.keys()][i] ?? null, get length() { return local.size; } };
  S.r = { view: 'graph', id: null, ws: WS, tab: null, ticket: null };
  return local;
}
const START = { frames: { F: { title: 'Billing', x: 0, y: 0, w: 300, h: 100, members: [] } }, notes: { P: { text: 'Wait', w: 300, h: 40 } } };
test('a size picked for a frame\'s name or a card\'s note is kept in the engine, shows in a second page, and stays when the text or frame changes', async () => {
  const eng = engine(START);
  page(eng); await ensureLayout(WS); await settle();
  sizeFrame('F', 'XL'); sizeNote('o:P', 'S'); await settle();
  assert.equal(eng.db.frames.F.size, 'XL'); assert.equal(eng.db.notes.P.size, 'S');
  page(eng); await ensureLayout(WS); await settle(); // a second page, with no storage of its own
  assert.equal(savedLayout(SCOPE).frames[0].size, 'XL'); assert.equal(savedLayout(SCOPE).noteSizes['o:P'], 'S');
  writeNote(SCOPE, 'o:P', 'Wait for the keys', { w: 300, h: 40 }); await settle();
  assert.deepEqual(eng.db.notes.P, { text: 'Wait for the keys', w: 300, h: 40, size: 'S' }, 'the note keeps its size');
  nameFrame('F', 'Billing and tax'); await settle();
  assert.equal(eng.db.frames.F.size, 'XL', 'the frame keeps its size');
  sizeFrame('F', 'M'); await settle();
  assert.equal(eng.db.frames.F.size, undefined); assert.equal(savedLayout(SCOPE).frames[0].size, 'M');
  writeNote(SCOPE, 'o:P', '', null); await settle();
  writeNote(SCOPE, 'o:P', 'New', { w: 300, h: 40 }); await settle();
  assert.equal(savedLayout(SCOPE).noteSizes['o:P'], 'M', 'a new note after a removed one starts at M');
});

test('the sizes this browser kept move to the engine once, only for items with no size there, and the browser stops reading them', async () => {
  const eng = engine({ ...START, notes: { P: { text: 'Wait', w: 300, h: 40 }, Q: { text: 'Keys', w: 300, h: 40, size: 'L' } } });
  const old = { [WS]: { frames: { F: 'XL', Gone: 'S' }, notes: { P: 'S', Q: 'XL', R: 'L' } }, w2: { frames: { H: 'L' }, notes: {} } };
  const local = page(eng, new Map([['of.textsizes', JSON.stringify(old)]]));
  await ensureLayout(WS); await settle();
  assert.equal(eng.db.frames.F.size, 'XL'); assert.equal(eng.db.notes.P.size, 'S');
  assert.equal(eng.db.notes.Q.size, 'L', 'a size the engine already holds stays');
  assert.deepEqual(Object.keys(eng.db.frames), ['F']); assert.deepEqual(Object.keys(eng.db.notes).sort(), ['P', 'Q'], 'nothing is made for an item the engine has not');
  assert.deepEqual(JSON.parse(local.get('of.textsizes')), { w2: old.w2 }, 'this work stream\'s sizes leave the browser; another\'s wait for its graph');
  assert.equal(savedLayout(SCOPE).frames[0].size, 'XL');
  // A later load moves nothing again, though another page set the frame back to M.
  eng.db.frames.F.size = 'M'; eng.writes.length = 0;
  page(eng, local); await ensureLayout(WS); await settle();
  assert.deepEqual(eng.writes, []); assert.equal(savedLayout(SCOPE).frames[0].size, 'M');
  // The browser's sizes are never read again, even when one is left.
  local.set('of.textsizes', JSON.stringify({ [WS]: { frames: { F: 'S' }, notes: {} } }));
  assert.equal(savedLayout(SCOPE).frames[0].size, 'M');
});

test('Cmd+Z takes back a size change, and a write the engine does not save says why and puts back its size', async () => {
  const eng = engine({ ...START, frames: { F: { ...START.frames.F, size: 'L' } } });
  page(eng); await ensureLayout(WS); await settle();
  sizeFrame('F', 'XL'); sizeNote('o:P', 'S'); await settle();
  assert.equal(eng.db.notes.P.size, 'S');
  assert.equal(undoGraph(), true); await settle();
  assert.equal(eng.db.notes.P.size ?? 'M', 'M'); assert.equal(eng.db.frames.F.size, 'XL', 'one Cmd+Z takes back one change');
  assert.equal(undoGraph(), true); await settle();
  assert.equal(eng.db.frames.F.size, 'L');
  eng.failing = 1;
  sizeFrame('F', 'S');
  assert.equal(savedLayout(SCOPE).frames[0].size, 'S', 'the page shows the pick at once');
  await settle();
  assert.match(S.linkErr ?? '', /save the layout.*database is locked/i);
  assert.equal(eng.db.frames.F.size, 'L'); assert.equal(savedLayout(SCOPE).frames[0].size, 'L', 'the engine\'s size comes back');
});

// ---- Room at the zoom in use ----------------------------------------------------------------------------------------------------
test('zoomed out, a note that takes more room pushes the frame below it down with its cards, and a frame grows to hold its cards', async () => {
  const { makeRoom, CARD_GAP } = await import('../web/graph/layout.js');
  // U, a loose card with a note, over frame F (its name 30px above it) holding A over B; L a loose card under the frame.
  const pos = new Map([['U', { x: 0, y: 0 }], ['A', { x: 0, y: 150 }], ['B', { x: 0, y: 250 }], ['L', { x: 0, y: 400 }], ['R', { x: 600, y: 0 }]]);
  const at100 = new Map([['U', { w: 300, h: 90 }], ['A', { w: 300, h: 74 }], ['B', { w: 300, h: 74 }], ['L', { w: 300, h: 74 }], ['R', { w: 300, h: 74 }]]);
  const F = { id: 'F', x: -16, y: 134, w: 332, h: 206, members: ['A', 'B'] };
  const same = makeRoom(pos, at100, [F], { F: 30 });
  assert.equal(same.pos.size, 0, 'at 100% the layout has its room: nothing moves');
  assert.deepEqual(same.frames, [F]);
  const at25 = new Map([...at100, ['U', { w: 300, h: 300 }], ['A', { w: 300, h: 140 }]]); // U's note and A's note at their floor size
  const r = makeRoom(pos, at25, [F], { F: 70 });
  const f = r.frames[0], bottomU = 300;
  assert.equal(f.y - 70, bottomU, 'the frame\'s name sits just under the taller card above it');
  assert.equal(r.pos.get('A').y, 150 + (f.y - F.y), 'its cards move with it');
  assert.ok(r.pos.get('B').y >= r.pos.get('A').y + 140 + CARD_GAP, 'inside it, the card under a taller note moves down too');
  assert.ok(f.y + f.h >= r.pos.get('B').y + 74, 'the frame grows to hold its cards');
  assert.ok(r.pos.get('L').y >= f.y + f.h, 'the loose card under the frame moves below it');
  assert.equal(r.pos.has('R'), false, 'a card in another column stays where it is');
  assert.deepEqual(F, { id: 'F', x: -16, y: 134, w: 332, h: 206, members: ['A', 'B'] }, 'the stored frame is not changed');
});

test('a frame\'s name stands in clear space: never in the held zone round a card above it, nor on its note slot', async () => {
  const { makeRoom, NOTE_SLOT } = await import('../web/graph/layout.js');
  const { ZONE } = await import('../web/model/signs.js');
  // H, a held card, over frame F (its name 30px above it); N, a card with a note slot, over frame G in another column.
  const pos = new Map([['H', { x: 0, y: 0 }], ['A', { x: 0, y: 140 }], ['N', { x: 600, y: 0 }], ['B', { x: 600, y: 140 }], ['C', { x: 1200, y: 0 }], ['D', { x: 1200, y: 200 }]]);
  const size = new Map([...pos.keys()].map(id => [id, { w: 300, h: 80 }]));
  const F = { id: 'F', x: -16, y: 124, w: 332, h: 112, members: ['A'] }, G = { id: 'G', x: 584, y: 124, w: 332, h: 112, members: ['B'] }, K = { id: 'K', x: 1184, y: 184, w: 332, h: 112, members: ['D'] };
  const keep = { H: { l: ZONE.pad, t: ZONE.top, r: ZONE.pad, b: ZONE.bottom }, N: { l: 0, t: 0, r: 0, b: NOTE_SLOT } };
  const r = makeRoom(pos, size, [F, G, K], { F: 30, G: 30, K: 30 }, keep), at = id => r.frames.find(f => f.id === id);
  assert.ok(at('F').y - 30 >= 80 + ZONE.bottom, 'the name sits below the held zone round H');
  assert.ok(at('G').y - 30 >= 80 + NOTE_SLOT, 'the name sits below N\'s note slot');
  assert.equal(r.pos.get('A').y - 140, at('F').y - F.y, 'the frame\'s cards move with it');
  assert.deepEqual(at('K'), K, 'a frame with room to spare under a card with no zone or slot stays where it is');
});

test('a zoom that settles away from the one the graph was measured at draws it again, so notes and frame names get their room', async () => {
  const { apply } = await import('../web/graph/camera.js');
  const { ZOOM_ROOM_MS } = await import('../web/core/timing.js');
  const sent = [], el = () => ({ style: { setProperty() {} }, classList: { toggle() {} } });
  const box = { ...el(), _roomK: 1, dispatchEvent: e => sent.push(e.type) };
  const cam = { st: { view: { x: 0, y: 0, k: 0.5 } }, box, world: el(), vw: el(), pinH: [], bb: { x0: 0, y0: 0 }, ms: 1, W: 100, H: 100 };
  apply(cam); cam.st.view = { ...cam.st.view, k: 0.25 }; apply(cam);
  assert.deepEqual(sent, [], 'not while the zoom still moves');
  await new Promise(r => setTimeout(r, ZOOM_ROOM_MS + 50));
  assert.deepEqual(sent, ['gzoom'], 'once, when it rests');
  box._roomK = 0.25; cam.st.view = { ...cam.st.view, x: 40 }; apply(cam);
  await new Promise(r => setTimeout(r, ZOOM_ROOM_MS + 50));
  assert.deepEqual(sent, ['gzoom'], 'a pan at the measured zoom draws nothing again');
});
