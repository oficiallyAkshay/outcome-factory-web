// Frames on a work stream's graph (look B): made around the selected cards at any time, named, moved with
// their cards and sized by their edges in the Edit layout mode, joined or left by dropping a card, and removed with their cards left
// where they are. Each rule and each refused case, then the engine writes, then that a ticket graph has no frame controls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAD, fitOf, makeFrame, moveFrame, resizeFrame, dropCard, nameRoom } from '../web/model/frames.js';
import { toKept } from '../web/model/stream-layout.js';
import { CARD } from '../web/graph/layout.js';
import { makeEnv } from './fe-env.mjs';
import { S } from '../web/core/store.js';
import { savedLayout } from '../web/core/model.js';
import { ensureLayout } from '../web/ctl/layout.js';
const HEAD = 32; // the height of a frame's name band, as web/model/frames.js draws it
import { newFrame, editFrame, removeFrame, nameFrame, arrangeMove } from '../web/ctl/graph.js';
import { graphState } from '../web/graph/camera.js';
import { frameDrag, attachInput } from '../web/graph/input.js';
import { arrangeHtml } from '../web/views/graph-chrome.js';
import { arrangeOf } from '../web/draw.js';

// Cards 100 x 50. A and B sit in frame F; L is loose to the right; G is a second frame far below.
const card = (x, y) => ({ x, y, w: 100, h: 50 });
const boxesOf = o => new Map(Object.entries(o).map(([k, [x, y]]) => [k, card(x, y)]));
const F = { id: 'F', title: 'Billing', x: 0, y: 0, w: 400, h: 120, members: ['A', 'B'] };
const G = { id: 'G', title: 'Sign-in', x: 0, y: 600, w: 300, h: 120, members: ['C'] };
const world = () => ({ frames: [F, G], boxes: boxesOf({ A: [28, 28], B: [200, 28], C: [28, 628], L: [700, 0] }) });

// ---- Make a frame ----------------------------------------------------------------------------------------------------------------
test('a new frame fits the selected cards, PAD clear on each side, and keeps them as its cards', () => {
  const r = makeFrame(['L'], world(), 'N', 'Reports');
  assert.deepEqual(r.frame, { id: 'N', title: 'Reports', x: 700 - PAD, y: -PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['L'] });
  assert.deepEqual(fitOf([card(0, 0), card(200, 100)]), { x: -PAD, y: -PAD, w: 300 + 2 * PAD, h: 150 + 2 * PAD });
});
test('a new frame is refused with no card selected, around a card already in a frame, on another frame, or over a loose card', () => {
  assert.match(makeFrame([], world(), 'N').err, /Select cards first/);
  assert.match(makeFrame(['L', 'A'], world(), 'N').err, /A is already in a frame/, 'a card is in one frame at most');
  const near = { frames: [F], boxes: boxesOf({ A: [28, 28], B: [200, 28], M: [410, 20] }) };
  assert.match(makeFrame(['M'], near, 'N').err, /on another frame/);
  const pair = { frames: [], boxes: boxesOf({ P: [0, 0], Q: [300, 0], R: [150, 10] }) };
  assert.match(makeFrame(['P', 'Q'], pair, 'N').err, /cover R, a card in no frame/);
});

// ---- Room for its name ------------------------------------------------------------------------------------------------------------
// A column as the flow lays it: U over A over D, 26px apart, so a frame around A alone has a card above it within reach of its name.
const column = () => ({ frames: [], boxes: boxesOf({ U: [0, 0], A: [0, 76], D: [0, 152] }) });
test('a frame made under a card goes down with its cards until its name is clear, so a click reaches the name and Remove frame', () => {
  const r = makeFrame(['A'], column(), 'N', 'Billing');
  const fit = fitOf([card(0, 76)]), dy = Math.ceil((50 + HEAD - fit.y) / 8) * 8;
  assert.deepEqual(r.frame, { id: 'N', title: 'Billing', ...fit, y: fit.y + dy, members: ['A'] });
  assert.deepEqual(r.spots, { A: [0, 76 + dy] }, 'its card goes down with it');
  assert.ok(r.frame.y - HEAD >= 50, 'the band above it, where its name sits, clears the card above');
  assert.deepEqual(nameRoom(r.frame, [], column().boxes), { dy: 0, by: null });
  const top = makeFrame(['U'], column(), 'T');
  assert.equal(top.spots, undefined, 'a frame with nothing above it stays fitted');
  const start = makeFrame(['U'], { ...column(), others: new Map([['__start', { x: 0, y: -60, w: 200, h: 40 }]]) }, 'S');
  assert.ok(start.frame.y - HEAD >= -20, 'a node above (the start node) is kept clear of the name too');
});
test('a card that sits just under a frame can be framed: the new frame and its card go down below that frame, name clear', () => {
  const tight = { frames: [F], boxes: boxesOf({ A: [28, 28], B: [200, 28], X: [28, 128] }) }; // X is 8px under F, inside a new frame's top room
  const r = makeFrame(['X'], tight, 'N', 'Next');
  assert.equal(r.err, undefined, 'not refused as lying on F');
  assert.ok(r.frame.y - HEAD >= F.y + F.h, 'its name band clears F');
  assert.deepEqual(r.spots, { X: [28, 128 + (r.frame.y - fitOf([card(28, 128)]).y)] }, 'its card goes down with it');
  const loose = { frames: [], boxes: boxesOf({ U: [0, 0], X: [0, 60] }) }; // a loose card 10px above, inside the top room
  assert.ok(makeFrame(['X'], loose, 'N').frame, 'a loose card just above is cleared the same way');
});
test('a frame moved, sized or grown so a card would cover its name is refused, naming the card', () => {
  const below = { frames: [{ id: 'F', title: '', ...fitOf([card(0, 400)]), members: ['A'] }], boxes: boxesOf({ U: [0, 0], A: [0, 400] }) };
  assert.match(moveFrame('F', 0, -334, below).err, /its name would lie under U/);
  const f = below.frames[0];
  assert.match(resizeFrame('F', { ...f, y: 70, h: f.y + f.h - 70 }, below).err, /its name would lie under U/);
  assert.ok(moveFrame('F', 0, 100, below).frame, 'a move with its name clear is kept');
});

// ---- Move a frame ----------------------------------------------------------------------------------------------------------------
test('dragging a frame moves every card in it by the same step', () => {
  const r = moveFrame('F', 0, 200, world());
  assert.deepEqual([r.frame.x, r.frame.y], [0, 200]);
  assert.deepEqual(r.spots, { A: [28, 228], B: [200, 228] }, 'only its own cards move');
});
test('a frame move onto another frame or over a loose card is refused', () => {
  assert.match(moveFrame('F', 0, 560, world()).err, /on another frame/);
  assert.match(moveFrame('F', 400, 0, world()).err, /cover L, a card in no frame/);
});

// ---- Size a frame ----------------------------------------------------------------------------------------------------------------
test('a frame sizes by its edges and cannot shrink smaller than its cards', () => {
  assert.deepEqual(resizeFrame('F', { x: 0, y: 0, w: 500, h: 300 }, world()).frame, { ...F, w: 500, h: 300 });
  const r = resizeFrame('F', { x: 100, y: 0, w: 50, h: 40 }, world()).frame, fit = fitOf([card(28, 28), card(200, 28)]);
  assert.ok(r.x <= fit.x && r.y <= fit.y && r.x + r.w >= fit.x + fit.w && r.y + r.h >= fit.y + fit.h, 'it still holds its cards');
});
test('a frame sized onto another frame or over a loose card is refused', () => {
  assert.match(resizeFrame('F', { x: 0, y: 0, w: 400, h: 700 }, world()).err, /on another frame/);
  assert.match(resizeFrame('F', { x: 0, y: 0, w: 800, h: 120 }, world()).err, /cover L, a card in no frame/);
});

// ---- Drop a card in or out (Edit layout mode) ------------------------------------------------------------------------------------
test('a card dropped in a frame joins it and the frame grows to fit it', () => {
  const r = dropCard('L', [330, 60], world());
  assert.deepEqual(r.before, []);
  assert.deepEqual(r.after[0].members, ['A', 'B', 'L']);
  assert.equal(r.after[0].w, 330 + 100 + PAD, 'the right edge grew to take the card');
  assert.equal(r.after[0].h, 60 + 50 + PAD);
});
test('a card dropped out of its frame leaves it, and a card dropped into another frame leaves its old one', () => {
  const out = dropCard('B', [700, 300], world());
  assert.deepEqual(out.before.map(f => [f.id, f.members]), [['F', ['A']]]);
  assert.deepEqual(out.after, []);
  const move = dropCard('B', [150, 640], world());
  assert.deepEqual(move.before.map(f => [f.id, f.members]), [['F', ['A']]]);
  assert.deepEqual(move.after.map(f => [f.id, f.members]), [['G', ['C', 'B']]], 'in one frame at most');
});
test('a card dragged into a frame and set below its cards joins that frame, and the frame grows down to take it', () => {
  const r = dropCard('L', [28, 160], world(), 'F');
  assert.deepEqual([r.before, r.after.map(f => [f.id, f.members, f.h])], [[], [['F', ['A', 'B', 'L'], 160 + 50 + PAD]]]);
  assert.deepEqual(dropCard('L', [28, 160], world()), { before: [], after: [] }, 'with no frame named, its middle outside every frame keeps it loose');
});
test('a card moved inside its own frame changes nothing when the frame already holds it', () => {
  assert.deepEqual(dropCard('A', [40, 40], world()), { before: [], after: [] });
});
test('a drop is refused when the card would lie under a frame it is not in, or the frame would grow onto a frame or a loose card', () => {
  assert.match(dropCard('L', [380, 100], world()).err, /under a frame it is not in/, 'its middle is outside, its edge on the frame');
  assert.match(dropCard('L', [28, 540], { ...world(), frames: [{ ...F, h: 580 }, G] }).err, /on another frame/, 'growing down onto G');
  const tight = { frames: [F], boxes: boxesOf({ A: [28, 28], B: [200, 28], M: [300, 130], L: [700, 0] }) };
  assert.match(dropCard('L', [150, 70], tight).err, /cover M, a card in no frame/);
});

// ---- The page and the engine -------------------------------------------------------------------------------------------------
const WS = 'w1', SCOPE = `all:${WS}:open`;
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };
function engine(start = {}) {
  const db = { cards: {}, frames: {}, notes: {}, ...structuredClone(start) }, order = [];
  const routes = new Proxy({}, { get(_, key) {
    const m = /^(GET|PUT|DELETE) streams\/w1\/layout(?:\/(cards|frames|notes)\/([^/?]+))?$/.exec(key);
    if (!m) return undefined;
    const [, method, kind, item] = m;
    if (method === 'GET' && !kind) return () => ({ stream: WS, ...structuredClone(db) });
    return body => { order.push(`${method} ${kind}/${item}`); if (method === 'PUT') db[kind][item] = body; else delete db[kind][item]; return { stream: WS, ...structuredClone(db) }; };
  } });
  return { db, routes, order };
}
// The work stream's graph with the cards at these spots (as the draw left them) and these selected.
async function page(eng, spots, sel = []) {
  const env = makeEnv(eng.routes);
  S.r = { view: 'graph', id: null, ws: WS, tab: null, ticket: null };
  await ensureLayout(WS); await settle();
  const pos = new Map(Object.entries(spots).map(([k, [x, y]]) => [k, { x, y }]));
  graphState.cam = { pos, size: new Map([...pos.keys()].map(k => [k, { w: 100, h: 50 }])), box: { _sel: new Set(sel) }, st: { view: { x: 0, y: 0, k: 1 } } };
  eng.order.length = 0;
  return env;
}

test('Frame makes a frame around the selected cards: their spots are written first, then the frame, its name typed next', async () => {
  const eng = engine();
  await page(eng, { 'o:A': [0, 0], 'o:B': [200, 0], 'o:L': [700, 0] }, ['o:A', 'o:B']);
  newFrame(); await settle();
  assert.deepEqual(eng.order.map(x => x.replace(/\/f\w+$/, '/new')), ['PUT cards/A', 'PUT cards/B', 'PUT frames/new']);
  const [f] = Object.values(eng.db.frames);
  assert.deepEqual(f, toKept({ title: '', x: -PAD, y: -PAD, w: 300 + 2 * PAD, h: 50 + 2 * PAD, members: ['A', 'B'] }, CARD.outcome), 'kept in the engine\'s units');
  assert.equal(graphState.cam.box._sel, null, 'the selection is the frame now');
  const id = Object.keys(eng.db.frames)[0];
  nameFrame(id, 'Billing'); await settle();
  assert.equal(eng.db.frames[id].title, 'Billing');
});
test('Frame writes again a card kept at a size it is no longer drawn at (an older page kept it open), so the engine sees it fit', async () => {
  const eng = engine({ cards: { A: { x: 0, y: 0, w: 100, h: 502 } } });
  await page(eng, { 'o:A': [0, 0] }, ['o:A']);
  newFrame(); await settle();
  assert.deepEqual(eng.order.map(x => x.replace(/\/f\w+$/, '/new')), ['PUT cards/A', 'PUT frames/new'], 'its spot is the same, its size is not');
  assert.equal(eng.db.cards.A.h, 50, 'kept at the size it is drawn at, so the frame around it holds it');
});
test('a refused frame writes nothing and says why', async () => {
  const eng = engine({ cards: { A: card(0, 0) }, frames: { F: { title: 'F', x: -PAD, y: -PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['A'] } } });
  await page(eng, { 'o:A': [0, 0], 'o:L': [700, 0] }, ['o:A', 'o:L']);
  newFrame(); await settle();
  assert.deepEqual(eng.order, []);
  assert.match(S.linkErr, /Could not make a frame: A is already in a frame/);
});
// The canvas with the multi-select gesture attached (graph/input.js): a Cmd+drag on empty canvas selects the cards its box touches.
function canvas(spots) {
  const L = {}, cls = () => ({ add() {}, remove() {}, toggle() {}, contains: () => false }), world = { closest: () => null, append() {} };
  const box = { classList: cls(), dataset: {}, style: {}, addEventListener: (t, f) => (L[t] ??= []).push(f), removeEventListener: (t, f) => { L[t] = L[t].filter(x => x !== f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, querySelectorAll: () => [], querySelector: () => null };
  const pos = new Map(Object.entries(spots).map(([k, [x, y]]) => [k, { x, y }])), size = new Map([...pos.keys()].map(k => [k, { w: 100, h: 50 }]));
  const cam = { pos, size, box, st: { view: { x: 0, y: 0, k: 1 } }, W: 1000, H: 800 };
  box._g = { cam, pos, size, world, els: new Map([...pos.keys()].map(k => [k, { dataset: { id: k }, style: {}, classList: cls() }])), byId: new Map(), arr: { on: false }, frames: [], cb: { onGroup() {} }, rewire() {}, light() {}, picked: () => null };
  attachInput(box); graphState.cam = cam;
  const fire = (t, e) => { let stop = false; const ev = { button: 0, pointerId: 1, target: world, metaKey: true, preventDefault() {}, stopPropagation: () => { stop = true; }, ...e }; for (const f of [...(L[t] ?? [])]) { if (stop) break; f(ev); } };
  return { cmdDrag([x0, y0], [x1, y1]) { fire('pointerdown', { clientX: x0, clientY: y0 }); fire('pointermove', { clientX: x1, clientY: y1 }); fire('pointerup', { clientX: x1, clientY: y1 }); } };
}
test('cards selected with Cmd+drag become the members of the frame Frame makes; a selection whose frame would lie on another frame is refused', async () => {
  const eng = engine(), spots = { 'o:A': [0, 0], 'o:B': [200, 0], 'o:M': [330, 0] };
  await page(eng, spots);
  const g = canvas(spots);
  g.cmdDrag([-10, -10], [250, 60]); // the box touches A and B, not M
  assert.deepEqual([...graphState.cam.box._sel].sort(), ['o:A', 'o:B']);
  newFrame(); await settle();
  const [id] = Object.keys(eng.db.frames);
  assert.deepEqual(eng.db.frames[id].members, ['A', 'B'], 'the selected cards are its members');
  assert.deepEqual(savedLayout(SCOPE).frames.map(f => f.members), [['o:A', 'o:B']]);
  eng.order.length = 0;
  g.cmdDrag([320, -10], [440, 60]); // M alone: its frame, PAD clear, would reach into the new frame's right edge
  assert.deepEqual([...graphState.cam.box._sel], ['o:M']);
  newFrame(); await settle();
  assert.deepEqual(eng.order, [], 'nothing written');
  assert.match(S.linkErr, /Could not make a frame: it would lie on another frame/);
  assert.equal(Object.keys(eng.db.frames).length, 1);
});
test('a frame moved in Edit layout mode writes its cards and itself; one moved onto a loose card writes nothing', async () => {
  const start = { cards: { A: card(0, 0) }, frames: { F: { title: 'F', x: -PAD, y: -PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['A'] } } };
  let eng = engine(start);
  await page(eng, { 'o:A': [0, 0], 'o:L': [700, 0] });
  editFrame({ id: 'F', dx: 0, dy: 200 }); await settle();
  assert.deepEqual(eng.order, ['PUT frames/F', 'PUT cards/A', 'PUT frames/F'], 'the frame over both spots, its card, then the frame at its new spot');
  assert.deepEqual([eng.db.cards.A.y, eng.db.frames.F.y, eng.db.frames.F.h], [200, 200 - PAD, 50 + 2 * PAD]);
  eng = engine(start);
  await page(eng, { 'o:A': [0, 0], 'o:L': [700, 0] });
  editFrame({ id: 'F', dx: 680, dy: 0 }); await settle();
  assert.deepEqual(eng.order, []);
  assert.match(S.linkErr, /Could not move the frame: it would cover L/);
  editFrame({ id: 'F', rect: { x: -PAD, y: -PAD, w: 40, h: 40 } }); await settle();
  assert.deepEqual(eng.order, ['PUT frames/F']);
  assert.equal(eng.db.frames.F.w, toKept({ w: 100 + 2 * PAD }, CARD.outcome).w, 'sized no smaller than its card');
});
test('a card dropped in a frame is written before the frame that grows; one dropped out, after the frame that loses it', async () => {
  const start = { cards: { A: card(0, 0) }, frames: { F: { title: 'F', x: -PAD, y: -PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['A'] } } };
  let eng = engine(start);
  await page(eng, { 'o:A': [0, 0], 'o:L': [700, 0] });
  S.garr = { scope: SCOPE, on: true, undo: [] };
  graphState.cam.pos.set('o:L', { x: 60, y: 20 });
  arrangeMove('o:L', [60, 20], { w: 100, h: 50 }); await settle();
  assert.deepEqual(eng.order, ['PUT cards/L', 'PUT frames/F']);
  assert.deepEqual(eng.db.frames.F.members, ['A', 'L']);
  eng = engine(start);
  await page(eng, { 'o:A': [0, 0], 'o:L': [700, 0] });
  S.garr = { scope: SCOPE, on: true, undo: [] };
  arrangeMove('o:A', [400, 300], { w: 100, h: 50 }); await settle();
  assert.deepEqual(eng.order, ['PUT frames/F', 'PUT cards/A']);
  assert.deepEqual(eng.db.frames.F.members, []);
});
// ---- Judged as drawn ----------------------------------------------------------------------------------------------------------
// The engine's own rules (src/layout.mjs): no two kept frames overlap, and a kept frame is no smaller than its kept cards.
function engineFaults(db) {
  const meet = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, out = [], ids = Object.keys(db.frames);
  ids.forEach((a, i) => ids.slice(i + 1).forEach(b => { if (meet(db.frames[a], db.frames[b])) out.push(`${a} overlaps ${b}`); }));
  for (const [id, f] of Object.entries(db.frames)) {
    const c = f.members.map(m => db.cards[m]).filter(Boolean);
    if (c.length && f.h < Math.max(...c.map(b => b.y + b.h)) - Math.min(...c.map(b => b.y))) out.push(`${id} is smaller than its cards`);
  }
  return out;
}
test('a frame kept taller than it is drawn (a card in it was open) does not refuse a move into the space below its drawn edge', async () => {
  // A was kept open (250 high) and F was fitted round it; A is closed now, so F is drawn 82 high, with room under it.
  const eng = engine({ cards: { A: { x: 0, y: 0, w: 100, h: 250 }, C: card(0, 400) }, frames: {
    F: { title: 'Nit fixes', x: -PAD, y: -PAD, w: 100 + 2 * PAD, h: 250 + 2 * PAD, members: ['A'] },
    G: { title: 'G', x: -PAD, y: 400 - PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['C'] } } });
  await page(eng, { 'o:A': [0, 0], 'o:C': [0, 400] });
  graphState.cam.frames = [{ id: 'F', x: -PAD, y: -PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['o:A'] }, { id: 'G', x: -PAD, y: 400 - PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['o:C'] }];
  S.linkErr = null;
  editFrame({ id: 'G', dx: 0, dy: -284 }); await settle(); // G's top to y 100: 34px under F as drawn, inside F as kept
  assert.equal(S.linkErr, null, 'not refused');
  assert.deepEqual([eng.db.frames.G.y, eng.db.cards.C.y], [100, 116], 'G and its card moved by the drag');
  assert.deepEqual([eng.db.frames.F.h, eng.db.cards.A.h], [50 + 2 * PAD, 50], 'F and its card are kept at the size they are drawn at');
  assert.deepEqual(engineFaults(eng.db), [], 'the engine accepts the layout');
});
test('with an open card pushing a frame down, a frame or card moved next to it is judged by where things are drawn', async () => {
  // A is open (500 high): F is drawn round it and G, kept at y 134, is drawn pushed down by 400. H is a third frame far right.
  const start = { cards: { A: card(0, 0), C: card(0, 150), D: card(600, 0) }, frames: {
    F: { title: 'F', x: -PAD, y: -PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['A'] },
    G: { title: 'G', x: -PAD, y: 150 - PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['C'] },
    H: { title: 'H', x: 600 - PAD, y: -PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['D'] } } };
  const drawn = async (eng, extra = {}) => {
    await page(eng, { 'o:A': [0, 0], 'o:C': [0, 550], 'o:D': [600, 0], ...extra });
    graphState.cam.size.set('o:A', { w: 100, h: 500 });
    graphState.cam.frames = [{ id: 'F', x: -PAD, y: -PAD, w: 100 + 2 * PAD, h: 500 + 2 * PAD, members: ['o:A'] }, { id: 'G', x: -PAD, y: 550 - PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['o:C'] }, { id: 'H', x: 600 - PAD, y: -PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['o:D'] }];
    S.linkErr = null;
  };
  let eng = engine(start);
  await drawn(eng);
  editFrame({ id: 'H', dx: -600, dy: 300 }); await settle(); // clear of F and G as kept, on F as drawn
  assert.deepEqual(eng.order, [], 'nothing written');
  assert.match(S.linkErr, /Could not move the frame: it would lie on another frame/, 'refused: it would visibly lie on F');
  eng = engine(start);
  await drawn(eng);
  editFrame({ id: 'H', dx: 0, dy: 700 }); await settle(); // far below G as drawn
  assert.equal(S.linkErr, null);
  assert.deepEqual([eng.db.frames.H.y, eng.db.cards.D.y], [700 - PAD, 700], 'kept as the same shift of its kept spots');
  // A loose card dropped on G as drawn is refused; one dropped into G as drawn joins it, kept at G's kept spot.
  eng = engine({ ...start, cards: { ...start.cards, L: card(900, 0) } });
  await drawn(eng, { 'o:L': [900, 0] });
  S.garr = { scope: SCOPE, on: true, undo: [] };
  arrangeMove('o:L', [80, 560], { w: 100, h: 50 }); await settle(); // its middle outside G as drawn, its edge on it
  assert.deepEqual(eng.order, []);
  assert.match(S.linkErr, /Could not move the card: it would lie under a frame it is not in/);
  arrangeMove('o:L', [0, 560], { w: 100, h: 50 }); await settle(); // its middle in G as drawn
  assert.deepEqual(eng.db.frames.G.members, ['C', 'L']);
  assert.deepEqual([eng.db.cards.L.y, eng.db.frames.G.y], [560 - 400, 150 - PAD], 'the card and G kept less the push the graph draws them with');
  assert.deepEqual(engineFaults(eng.db), []);
});
test('Remove frame takes the frame away and leaves its cards where they are', async () => {
  const eng = engine({ cards: { A: card(0, 0) }, frames: { F: { title: 'F', x: -PAD, y: -PAD, w: 100 + 2 * PAD, h: 50 + 2 * PAD, members: ['A'] } } });
  await page(eng, { 'o:A': [0, 0] });
  removeFrame('F'); await settle();
  assert.deepEqual(eng.order, ['DELETE frames/F']);
  assert.deepEqual(eng.db.cards.A, card(0, 0));
  assert.deepEqual(savedLayout(SCOPE).frames, []);
});

// ---- The canvas ---------------------------------------------------------------------------------------------------------------
test('in Edit layout mode a drag on a frame moves its cards with it, and a drag on an edge sizes it; each drop goes to onFrame', () => {
  const L = {}, got = [], style = {};
  const box = { addEventListener: (t, f) => { L[t] = f; }, removeEventListener: (t) => { delete L[t]; }, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  const el = { dataset: { frame: 'F' }, style, classList: { add() {}, remove() {} } }, cardEl = { style: {} };
  const c = { cam: { st: { view: { x: 0, y: 0, k: 1 } } }, frames: [{ ...F, members: ['A'] }], pos: new Map([['A', { x: 28, y: 28 }]]), els: new Map([['A', cardEl]]), rewire() {}, cb: { onFrame: m => got.push(m) } };
  frameDrag(box, c, { clientX: 0, clientY: 0 }, el, '');
  L.pointermove({ clientX: 80, clientY: 40 });
  assert.equal(cardEl.style.left, '108px', 'the card follows the frame');
  L.pointerup();
  frameDrag(box, c, { clientX: 400, clientY: 0 }, el, 'e');
  L.pointermove({ clientX: 480, clientY: 0 }); L.pointerup();
  assert.deepEqual(got, [{ id: 'F', dx: 80, dy: 40 }, { id: 'F', rect: { x: 0, y: 0, w: 480, h: 120 } }]);
});

test('in Edit layout mode a card dragged into a frame in its own column is a drop into the frame, not a reorder', () => {
  const L = {}, moved = [], orders = [], cls = () => ({ add() {}, remove() {}, toggle() {}, contains: () => false });
  const box = { classList: cls(), dataset: {}, addEventListener: (t, f) => (L[t] ??= []).push(f), removeEventListener: (t, f) => { L[t] = L[t].filter(x => x !== f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, querySelectorAll: () => [], querySelector: () => null };
  const els = new Map(), cardOf = id => els.get(id) ?? els.set(id, { dataset: { id }, style: {}, classList: cls(), closest: s => (s === '.gcanvas' ? box : s.startsWith('.gn') ? cardOf(id) : null) }).get(id);
  const pos = new Map([['A', { x: 0, y: 0 }], ['B', { x: 0, y: 100 }], ['C', { x: 0, y: 200 }]]);
  box._g = { cam: { st: { view: { x: 0, y: 0, k: 1 } }, W: 1000, H: 800 }, pos, size: new Map([...pos.keys()].map(k => [k, { w: 300, h: 74 }])), byId: new Map([...pos.keys()].map(k => [k, { id: k, key: k, kind: 'outcome' }])), els, arr: { on: true },
    frames: [{ id: 'F', x: -PAD, y: 200 - PAD, w: 300 + 2 * PAD, h: 74 + 2 * PAD, members: ['C'] }], cb: { onArrange: (id, xy) => moved.push([id, xy]), onReorder: m => orders.push(m), onFrame() {} }, rewire() {}, light() {}, picked: () => null };
  attachInput(box);
  const fire = (t, e) => { let stop = false; const ev = { button: 0, clientX: 0, clientY: 0, pointerId: 1, preventDefault() {}, stopPropagation: () => { stop = true; }, ...e }; for (const f of [...(L[t] ?? [])]) { if (stop) break; f(ev); } };
  fire('pointerdown', { target: cardOf('A') }); fire('pointermove', { clientX: 0, clientY: 120 }); fire('pointermove', { clientX: 0, clientY: 216 }); fire('pointerup', { target: cardOf('A') });
  assert.deepEqual(orders, [], 'no reorder');
  assert.equal(moved.length, 1, 'one free drop, which the controller puts in the frame');
  assert.equal(moved[0][0], 'A');
});

// ---- Work stream graphs only -----------------------------------------------------------------------------------------------------
test('the ticket graph inside an outcome shows no frame controls; a work stream graph shows Frame at any time', async () => {
  const eng = engine();
  await page(eng, {});
  const ticketGraph = arrangeOf('OSS-1'), streamGraph = arrangeOf(SCOPE);
  assert.equal(ticketGraph.framing, false);
  assert.deepEqual(ticketGraph.frames, []);
  for (const on of [false, true]) assert.doesNotMatch(arrangeHtml({ ...ticketGraph, on }), /gframe/);
  assert.equal(streamGraph.framing, true);
  assert.match(arrangeHtml({ ...streamGraph, on: false }), /data-act="gframe:new"[^>]*>Frame</);
  assert.match(arrangeHtml({ ...streamGraph, on: true }), /data-act="gframe:new"/);
});
