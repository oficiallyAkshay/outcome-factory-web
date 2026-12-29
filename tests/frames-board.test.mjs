// Frames on a real board: web/app.js booted in the DOM test environment over an engine that keeps the layout with the engine's own
// frame rules (a write that breaks one is a 409 with the stored layout). Every step is the user's own gesture on what the page drew:
// a Cmd+drag selects cards, Frame frames them, and in Edit layout mode a drag moves a frame, a drag on its edge sizes it, and a card
// dropped in or out joins or leaves it. A move onto a loose card goes back. Cmd+Z then takes each change back, written to the engine.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { boardRow } from './helpers/rows.mjs';
import { toKept } from '../web/model/stream-layout.js';
import { CARD } from '../web/graph/layout.js';

const NOW = Date.now(), H = 36e5;
const out = (id, title) => boardRow(id, { title, body: 'Done when\n- [ ] It works\n', updated: NOW - H, job: 'outcome' });
const tickets = [out('OF-1', 'Billing page'), out('OF-2', 'Invoices'), out('OF-3', 'Receipts'), out('OF-4', 'Sign-in')];
const read = {
  tickets, lanes: [{ id: 'main', name: 'Main', mode: 'on', slots: 2 }], next: [], runs: [],
  stats: { slots: { used: 0, total: 2 }, paused: false, machine: 'Test Mac' }, questions: [], version: { version: '0.31.0' },
  config: { paused: false }, roles: [], integrations: [], metrics: [], statuses: { statuses: [], writes: [] }, notes: { entries: [] },
};

// The engine's layout store for the work stream, with its frame rules (src/layout.mjs): no two frames overlap, a card is in one
// frame at most, and a frame is never smaller than its cards.
const span = r => ({ x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h });
const overlaps = (a, b) => { const p = span(a), q = span(b); return p.x1 < q.x2 && q.x1 < p.x2 && p.y1 < q.y2 && q.y1 < p.y2; };
function problems({ cards, frames }) {
  const bad = [], ids = Object.keys(frames), home = {};
  ids.forEach((a, i) => ids.slice(i + 1).forEach(b => { if (overlaps(frames[a], frames[b])) bad.push(`${a} overlaps ${b}`); }));
  for (const f of ids) for (const m of frames[f].members) { if (home[m]) bad.push(`${m} in two frames`); home[m] = f; }
  for (const f of ids) {
    const held = frames[f].members.map(m => cards[m]).filter(Boolean).map(span);
    if (held.length && (frames[f].w < Math.max(...held.map(b => b.x2)) - Math.min(...held.map(b => b.x1)) || frames[f].h < Math.max(...held.map(b => b.y2)) - Math.min(...held.map(b => b.y1)))) bad.push(`${f} too small`);
  }
  return bad;
}
const db = { cards: {}, frames: {}, notes: {} }, writes = [], refused = [];
const reply = (status, json) => ({ ok: status < 400, status, json: async () => json, text: async () => JSON.stringify(json) });
async function fetchFake(url, init = {}) {
  const path = decodeURIComponent(String(url).replace(/^.*?\/api\//, '').split('?')[0]), method = init.method ?? 'GET';
  const m = /^streams\/main\/layout(?:\/(cards|frames|notes)\/(.+))?$/.exec(path);
  if (m) {
    const [, kind, item] = m;
    if (!kind) return reply(200, { stream: 'main', ...structuredClone(db) });
    const next = { ...db, [kind]: { ...db[kind] } };
    if (method === 'PUT') next[kind][item] = JSON.parse(init.body); else delete next[kind][item];
    const bad = problems(next);
    if (bad.length) { refused.push(...bad); return reply(409, { error: bad.join('; '), details: { layout: { stream: 'main', ...structuredClone(db) } } }); }
    writes.push(`${method} ${kind}/${item}`); db[kind] = next[kind];
    return reply(200, { stream: 'main', ...structuredClone(db) });
  }
  const body = read[path];
  return body === undefined ? reply(404, { error: 'no route' }) : reply(200, body);
}

let dom, win, loc, restore, realST, realSI;
const tall = new Map(); // a card opened taller than 80: its id -> its height
const $ = sel => dom.document.querySelector(sel);
const settle = async (n = 8) => { for (let i = 0; i < n; i++) { await new Promise(r => realST(r, 5)); dom.flushFrames(3); } };
const go = async hash => { loc.hash = hash; win.dispatchEvent(new win.Event('hashchange')); await settle(); };
const canvas = () => $('.gcanvas');
const g = () => canvas()._g;
// A world point (the graph's own pixels) as the screen point a pointer event carries; the canvas sits at the page's top left.
const screen = ([x, y]) => { const { x: vx, y: vy, k } = g().cam.st.view; return { clientX: x * k + vx, clientY: y * k + vy }; };
function fire(el, type, at, extra = {}) {
  const e = new win.Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { button: 0, pointerId: 1, metaKey: false, ctrlKey: false, shiftKey: false, ...screen(at), ...extra });
  el.dispatchEvent(e);
}
// A drag the way a browser sends it: down on the part, moves on the canvas, up.
async function drag(el, from, to, extra = {}) {
  fire(el, 'pointerdown', from, extra);
  for (const t of [0.5, 1]) fire(canvas(), 'pointermove', [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], extra);
  fire(canvas(), 'pointerup', to, extra);
  await settle();
}
const cardEl = id => $(`.gn[data-id$="${id}"]`);
const key = id => [...g().pos.keys()].find(k => k.endsWith(id));
const spot = id => ({ ...g().pos.get(key(id)) });
const mid = id => { const p = spot(id), z = g().size.get(key(id)); return [p.x + z.w / 2, p.y + z.h / 2]; };
const frameEl = () => $('.gfr');
const frameOf = () => Object.values(db.frames)[0];
const cmdZ = async () => { dom.document.dispatchEvent(Object.assign(new win.Event('keydown', { bubbles: true, cancelable: true }), { key: 'z', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false })); await settle(); };

before(async () => {
  dom = makeDom(readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '').replace(/<link[^>]*>/g, ''));
  restore = dom.install();
  win = dom.window; loc = win.location;
  Object.assign(loc, { href: 'http://engine.test/', hash: '', search: '', origin: 'http://engine.test', hostname: 'engine.test' });
  const proto = Object.getPrototypeOf(dom.document.body);
  for (let p = proto; p; p = Object.getPrototypeOf(p)) if (Object.hasOwn(p, 'getClientRects')) {
    p.getClientRects = function () { return this.isConnected && !this.closest('[hidden]') ? [{}] : []; };
    Object.defineProperty(p, 'clientWidth', { get() { return this.isConnected ? 1200 : 0; }, configurable: true }); // the graph draws into a canvas with a size
    Object.defineProperty(p, 'clientHeight', { get() { return this.isConnected ? 800 : 0; }, configurable: true });
    p.setPointerCapture ??= () => {}; p.releasePointerCapture ??= () => {};
    // A drawn card has the size a browser gives it (its width is the layout's, 80 tall closed); nothing else is measured.
    Object.defineProperty(p, 'offsetWidth', { get() { return this.isConnected && this.classList?.contains('gn') ? CARD.outcome : 0; }, configurable: true });
    Object.defineProperty(p, 'offsetHeight', { get() { return this.isConnected && this.classList?.contains('gn') ? tall.get(this.dataset.id.replace(/^.*:/, '')) ?? 80 : 0; }, configurable: true });
    break;
  }
  win.HTMLIFrameElement ??= class HTMLIFrameElement {};
  realST = globalThis.setTimeout; realSI = globalThis.setInterval;
  globalThis.setTimeout = (...a) => { const t = realST(...a); t.unref?.(); return t; };
  globalThis.setInterval = (...a) => { const t = realSI(...a); t.unref?.(); return t; };
  const history = { length: 1, pushState(_s, _t, h) { loc.hash = h; win.dispatchEvent(new win.Event('hashchange')); }, replaceState(_s, _t, h) { loc.hash = h; }, back() {} };
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800, history, fetch: fetchFake, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win) });
  await import('../web/app.js');
  await settle(12);
  await go('#/graph/@main'); await settle(12);
});
after(() => { globalThis.setTimeout = realST; globalThis.setInterval = realSI; restore?.(); });

// Cards 630 x 80 as drawn, a frame keeps 16 clear around its cards; the engine keeps x and width in its own units (kept). The draw puts Billing page at (0, 0), Sign-in under it at (0, 108),
// Invoices at (658, 0) and Receipts at (1316, 0).
const PAD = 16, W = CARD.outcome, CH = 80, X2 = 658, X3 = 1316, kept = item => toKept(item, CARD.outcome);
const err = () => $('.glinkerr')?.textContent ?? '';
const state = () => structuredClone({ cards: db.cards, frames: db.frames });
const fid = () => Object.keys(db.frames)[0];
const drawnFrame = () => { const s = frameEl().style; return [s.left, s.top, s.width, s.height].map(v => parseFloat(v)); };
const edge = d => frameEl().querySelector(`.gfr-e.${d}`);

test('a Cmd+drag selects two cards, Frame frames them, and the typed name is kept in the engine', async () => {
  assert.deepEqual([spot('OF-1'), spot('OF-4'), spot('OF-2'), spot('OF-3')], [{ x: 0, y: 0 }, { x: 0, y: 108 }, { x: X2, y: 0 }, { x: X3, y: 0 }]);
  await drag(canvas(), [-30, -30], [700, 40], { metaKey: true }); // the box touches Billing page and Invoices, not Sign-in under them
  assert.deepEqual([...canvas()._sel].sort(), ['o:OF-1', 'o:OF-2']);
  $('[data-act="gframe:new"]').click(); await settle();
  assert.deepEqual(writes.map(w => w.replace(/frames\/.+/, 'frames/new')), ['PUT cards/OF-1', 'PUT cards/OF-2', 'PUT frames/new']);
  assert.deepEqual(frameOf(), kept({ title: '', x: -PAD, y: -PAD, w: X2 + W + 2 * PAD, h: CH + 2 * PAD, members: ['OF-1', 'OF-2'] }));
  assert.deepEqual(drawnFrame(), [-PAD, -PAD, X2 + W + 2 * PAD, CH + 2 * PAD], 'the page draws it where the engine keeps it');
  const name = frameEl().querySelector('.gfr-t');
  name.value = 'Billing'; name.dispatchEvent(new win.Event('change', { bubbles: true })); await settle();
  assert.equal(frameOf().title, 'Billing');
});

test('in Edit layout mode a frame moved onto a loose card goes back and writes nothing; a free move takes its cards with it', async () => {
  $('[data-act="garr:on"]').click(); await settle();
  assert.ok(edge('s'), 'the mode draws the frame\'s edges');
  const before = state(), n = writes.length;
  await drag(frameEl(), [430, -8], [430, 32]); // 40 down: the frame would lie on Sign-in
  assert.match(err(), /Could not move the frame: it would cover/);
  assert.equal(writes.length, n, 'nothing written');
  assert.deepEqual(state(), before);
  assert.deepEqual([spot('OF-1'), spot('OF-2')], [{ x: 0, y: 0 }, { x: X2, y: 0 }], 'its cards are drawn back where they were');
  await drag(frameEl(), [430, -8], [430, -208]); // 200 up, clear of every card
  console.log('DBG', JSON.stringify(db), JSON.stringify([...g().pos]), g().pos === (await import('../web/graph/camera.js')).graphState.cam?.pos);
  // The frame lets go of its cards, they move, and it takes them back at its new place: the engine never sees it smaller than them.
  assert.deepEqual(writes.slice(n), [`PUT frames/${fid()}`, 'PUT cards/OF-1', 'PUT cards/OF-2', `PUT frames/${fid()}`]);
  assert.deepEqual(frameOf().members, ['OF-1', 'OF-2']);
  assert.deepEqual([db.cards['OF-1'].y, db.cards['OF-2'].y, frameOf().y], [-200, -200, -200 - PAD]);
  assert.deepEqual([spot('OF-1'), spot('OF-2')], [{ x: 0, y: -200 }, { x: X2, y: -200 }]);
  assert.equal(drawnFrame()[1], -200 - PAD);
});

test('a drag on a frame\'s edge sizes it; sizing it onto a card goes back', async () => {
  const n = writes.length, h0 = frameOf().h;
  await drag(edge('s'), [430, -104], [430, 16]); // the bottom edge 120 down
  assert.deepEqual(writes.slice(n), [`PUT frames/${fid()}`]);
  assert.equal(frameOf().h, h0 + 120);
  assert.equal(drawnFrame()[3], h0 + 120);
  const before = state(), m = writes.length;
  await drag(edge('e'), [X2 + W + PAD, -100], [X2 + W + PAD + 100, -100]); // the right edge 100 out: it would reach Receipts
  assert.match(err(), /Could not size the frame: it would cover/);
  assert.equal(writes.length, m);
  assert.deepEqual(state(), before);
});

test('a card dropped with its middle in a frame joins it; the frame never sizes smaller than its cards; dropped outside, it leaves', async () => {
  let n = writes.length;
  await drag(cardEl('OF-4'), [210, 148], [210, -56]); // Sign-in 204 up: its middle lies in the frame
  assert.deepEqual(writes.slice(n), ['PUT cards/OF-4', `PUT frames/${fid()}`], 'the card is written before the frame that holds it');
  assert.deepEqual(frameOf().members, ['OF-1', 'OF-2', 'OF-4']);
  assert.deepEqual(spot('OF-4'), { x: 0, y: -96 });
  n = writes.length;
  await drag(edge('s'), [430, 16], [430, -300]); // the bottom edge far up, past its cards
  assert.deepEqual(writes.slice(n), [`PUT frames/${fid()}`]);
  assert.deepEqual([frameOf().y, frameOf().h], [-200 - PAD, (-96 + CH) - -200 + 2 * PAD], 'it stops at its lowest card');
  n = writes.length;
  await drag(cardEl('OF-4'), [210, -56], [210, 344]); // Sign-in 400 down, out of the frame
  assert.deepEqual(writes.slice(n), [`PUT frames/${fid()}`, 'PUT cards/OF-4'], 'the frame lets go before the card moves');
  assert.deepEqual(frameOf().members, ['OF-1', 'OF-2']);
  assert.deepEqual(spot('OF-4'), { x: 0, y: 304 });
});

test('Cmd+Z takes back each change, one per press, each written to the engine, until no frame is left; the engine refused none', async () => {
  const steps = [
    ['the drop out', () => assert.deepEqual(frameOf().members, ['OF-1', 'OF-2', 'OF-4'])],
    ['the size to its cards', () => assert.equal(frameOf().h, 112 + 120)],
    ['the drop in', () => { assert.deepEqual(frameOf().members, ['OF-1', 'OF-2']); assert.deepEqual(spot('OF-4'), { x: 0, y: 108 }); }],
    ['the bottom edge', () => assert.equal(frameOf().h, 112)],
    ['the frame move', () => { assert.equal(frameOf().y, -PAD); assert.deepEqual([spot('OF-1'), spot('OF-2')], [{ x: 0, y: 0 }, { x: X2, y: 0 }]); }],
    ['the name', () => assert.equal(frameOf().title, '')],
    ['the frame', () => { assert.deepEqual(db.frames, {}); assert.equal(frameEl(), null); }],
  ];
  for (const [what, check] of steps) {
    const n = writes.length;
    await cmdZ();
    assert.ok(writes.length > n, `undoing ${what} writes to the engine`);
    check();
  }
  assert.deepEqual(refused, [], 'every write kept the engine\'s frame rules');
});

test('a card that opens taller inside a frame stays put, its frame grows around it, and the frame below moves down by the difference', async () => {
  const { ensureLayout } = await import('../web/ctl/layout.js');
  // Two frames in a row, one card each; Invoices and Receipts stay loose to the right.
  const card = (x, y) => kept({ x, y, w: W, h: CH });
  Object.assign(db, { cards: { 'OF-1': card(0, 0), 'OF-4': card(0, 200) }, frames: {
    top: kept({ title: 'Top', x: -PAD, y: -PAD, w: W + 2 * PAD, h: CH + 2 * PAD, members: ['OF-1'] }),
    low: kept({ title: 'Low', x: -PAD, y: 200 - PAD, w: W + 2 * PAD, h: CH + 2 * PAD, members: ['OF-4'] }),
  } });
  const draw = async () => { canvas()._sig = null; await ensureLayout('main', true); await settle(); };
  const drawn = id => { const s = $(`.gfr[data-frame="${id}"]`).style; return [parseFloat(s.top), parseFloat(s.height)]; };
  await draw();
  assert.deepEqual([spot('OF-1'), spot('OF-4'), drawn('top'), drawn('low')], [{ x: 0, y: 0 }, { x: 0, y: 200 }, [-PAD, 112], [200 - PAD, 112]], 'closed: as stored');
  tall.set('OF-1', 640); await draw();
  assert.deepEqual(spot('OF-1'), { x: 0, y: 0 }, 'the open card keeps its top left');
  assert.deepEqual(drawn('top'), [-PAD, 640 + 2 * PAD], 'its frame fits it');
  assert.deepEqual([spot('OF-4'), drawn('low')], [{ x: 0, y: 200 + 560 }, [200 - PAD + 560, 112]], 'the frame below moves down by the difference, with its card');
  tall.delete('OF-1'); await draw();
  assert.deepEqual([spot('OF-1'), spot('OF-4'), drawn('top'), drawn('low')], [{ x: 0, y: 0 }, { x: 0, y: 200 }, [-PAD, 112], [200 - PAD, 112]], 'closed again: all back');
});

test('a frame drawn round an open card gives the room back when the card closes, also after a reload; one sized larger by hand keeps its size', async () => {
  const { ensureLayout } = await import('../web/ctl/layout.js');
  // The top frame was fitted round OF-1 while it was open (640 tall); the low frame was sized by hand 200 deeper than its card.
  const card = (x, y, h = CH) => kept({ x, y, w: W, h });
  Object.assign(db, { cards: { 'OF-1': card(0, 0, 640), 'OF-4': card(0, 800) }, frames: {
    top: kept({ title: 'Top', x: -PAD, y: -PAD, w: W + 2 * PAD, h: 640 + 2 * PAD, members: ['OF-1'] }),
    low: kept({ title: 'Low', x: -PAD, y: 800 - PAD, w: W + 2 * PAD, h: CH + 2 * PAD + 200, members: ['OF-4'] }),
  } });
  const draw = async () => { canvas()._sig = null; await ensureLayout('main', true); await settle(); };
  const drawn = id => { const s = $(`.gfr[data-frame="${id}"]`).style; return [parseFloat(s.top), parseFloat(s.height)]; };
  tall.set('OF-1', 640); await draw();
  assert.deepEqual([drawn('top'), drawn('low')], [[-PAD, 640 + 2 * PAD], [800 - PAD, CH + 2 * PAD + 200]], 'open: as stored');
  tall.delete('OF-1'); await draw();
  assert.deepEqual(drawn('top'), [-PAD, CH + 2 * PAD], 'closed: the same padding under the card as above it');
  assert.deepEqual([spot('OF-1'), spot('OF-4'), drawn('low')], [{ x: 0, y: 0 }, { x: 0, y: 800 }, [800 - PAD, CH + 2 * PAD + 200]], 'nothing below moved; the hand-sized frame keeps its size');
  tall.set('OF-4', 400); await draw();
  assert.deepEqual(drawn('low'), [800 - PAD, 400 + 2 * PAD], 'the hand-sized frame still grows round a card that opens taller than it');
  tall.delete('OF-4'); await draw();
  assert.deepEqual(drawn('low'), [800 - PAD, CH + 2 * PAD + 200], 'and goes back to its own size');
  assert.deepEqual(refused, [], 'nothing was written that the engine refuses');
});
