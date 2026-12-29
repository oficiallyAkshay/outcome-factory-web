// One order: a card's height in its column on a work stream's graph is the order its outcome gets slots. A card
// moved in Edit layout sends the lane order with its layout, in the same save; Cmd+Z puts back both; a layout whose columns read
// another order than the engine's is put right by the next save.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { S } from '../web/core/store.js';
import { load } from '../web/ctl/load.js';
import { ensureLayout } from '../web/ctl/layout.js';
import { arrangeMove, arrangeGroup, undoGraph } from '../web/ctl/graph.js';
import { gscope } from '../web/core/model.js';
import { viewModel } from '../web/core/vm.js';
import { graphState } from '../web/graph/camera.js';
import { columnOrderEdit } from '../web/model/graph-edit.js';
import { makeEnv, engineRoutes, T } from './fe-env.mjs';

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
const settle = async () => { for (let i = 0; i < 20; i++) await wait(0); };
afterEach(() => wait(20));
const live = JSON.parse(readFileSync(new URL('./fixtures/one-order-live.json', import.meta.url), 'utf8'));
const SIZE = { w: 420, h: 100 };

// A work stream `w` whose outcomes hold these places, its layout these stored cards, and its canvas these cards drawn at these spots.
async function graph(order, cards, drawn) {
  await wait(25);
  const db = { cards: structuredClone(cards), frames: {}, notes: {} };
  const tickets = Object.entries(order).flatMap(([k, o]) => [T(k, null, 'ready', { job: 'outcome', lane: 'w', order: o }), T(`${k}-t`, k, 'ready')]);
  const layout = /^(PUT|DELETE) streams\/w\/layout\/cards\/(.+)$/;
  const routes = engineRoutes({ tickets, extra: { 'GET lanes': { lanes: [{ id: 'w', mode: 'live', slots: 1 }] }, 'GET streams/w/layout': () => ({ stream: 'w', ...structuredClone(db) }) } });
  for (const k of Object.keys(order)) {
    routes[`PUT outcomes/${k}/place`] = {};
    for (const m of ['PUT', 'DELETE']) routes[`${m} streams/w/layout/cards/${k}`] = (body, path) => { const id = decodeURIComponent(layout.exec(`${m} ${path}`)[2]); if (m === 'PUT') db.cards[id] = body; else delete db.cards[id]; return { stream: 'w', ...structuredClone(db) }; };
  }
  const env = makeEnv(routes);
  await load();
  S.r = { ...S.r, view: 'graph', ws: 'w', id: null, ticket: null };
  await ensureLayout('w'); await settle();
  const id = k => viewModel().graph.nodes.find(n => n.key === k).id;
  const pos = new Map(Object.entries(drawn).map(([k, [x, y]]) => [id(k), { x, y }]));
  graphState.cam = { pos, size: new Map([...pos.keys()].map(k => [k, SIZE])), box: { _sel: new Set() }, st: { view: { x: 0, y: 0, k: 1 } } };
  S.garr = { scope: gscope(), on: true, undo: [] };
  return { env, db, id, places: () => Object.fromEntries(env.sent('PUT', /^outcomes\/.+\/place$/).map(c => [decodeURIComponent(c.path.split('/')[1]), c.body.order])) };
}
const orderOf = key => S.outs.find(o => o.id === key).head.order;

test('a card moved above another card in its column gets slots before it, sent in the same save as its spot', async () => {
  const g = await graph({ A: 0, B: 1, C: 2 }, {}, { A: [0, 0], B: [0, 130], C: [0, 260] });
  arrangeMove(g.id('C'), [0, -160], SIZE); // dropped above A, in the same column
  await settle();
  assert.deepEqual(g.db.cards.C && [g.db.cards.C.x, g.db.cards.C.y], [0, -160], 'the spot is kept');
  assert.deepEqual(g.places(), { C: 0, A: 1, B: 2 }, 'the lane order follows the column, top to bottom');
  assert.deepEqual(['C', 'A', 'B'].map(orderOf), [0, 1, 2], 'and the graph shows it');
  assert.equal(S.gundo, null, 'one change, one Cmd+Z: no second Undo for the order');
});

test('Cmd+Z on the move puts back both the spot and the order', async () => {
  const g = await graph({ A: 0, B: 1, C: 2 }, {}, { A: [0, 0], B: [0, 130], C: [0, 260] });
  arrangeMove(g.id('C'), [0, 64], SIZE); // between A and B
  await settle();
  assert.deepEqual(g.places(), { A: 0, C: 1, B: 2 });
  g.env.calls.length = 0;
  assert.equal(undoGraph(), true);
  await settle();
  assert.deepEqual(g.places(), { A: 0, B: 1, C: 2 }, 'the old order is sent back');
  assert.equal(g.db.cards.C, undefined, 'and the card leaves its kept spot');
  assert.deepEqual(['A', 'B', 'C'].map(orderOf), [0, 1, 2]);
  assert.equal(undoGraph(), false, 'nothing more to take back');
});

test('a move that keeps every column in its order sends no order', async () => {
  const g = await graph({ A: 0, B: 1, C: 2 }, {}, { A: [0, 0], B: [0, 130], C: [0, 260] });
  arrangeMove(g.id('C'), [0, 400], SIZE); // lower in its column, still last
  arrangeMove(g.id('B'), [600, 0], SIZE); // out to a column of its own
  await settle();
  assert.deepEqual(g.places(), {});
});

test('a group dropped above a card in its column takes the earlier places', async () => {
  const g = await graph({ A: 0, B: 1, C: 2 }, {}, { A: [0, 0], B: [0, 130], C: [0, 260] });
  arrangeGroup(gscope(), { [g.id('B')]: [8, -300], [g.id('C')]: [8, -170] }); // left edges 8px off the column: still in it
  await settle();
  assert.deepEqual(g.places(), { B: 0, C: 1, A: 2 });
  g.env.calls.length = 0;
  undoGraph(); await settle();
  assert.deepEqual(g.places(), { A: 0, B: 1, C: 2 });
});

// The live shape: the stored layout of a work stream and the engine's places.
test('the stream as stored today reads one order: its columns top to bottom match the engine places', () => {
  const lane = o => Object.keys(o).sort((a, b) => o[a] - o[b]);
  const cards = Object.entries(live.today.cards).map(([key, c]) => ({ key, x: c.x, y: c.y }));
  assert.equal(columnOrderEdit(lane(live.today.order), cards, 210), null, 'the upper card already gets slots first');
  const fix = columnOrderEdit(lane(live.reported.order), cards, 210);
  assert.ok(fix, 'the reported order, with the lower card first, is a fault');
  const after = Object.fromEntries(fix.run.map(r => [decodeURIComponent(r.path.split('/')[1]), r.body.order]));
  assert.ok(after['SD-3'] < after['SD-4'], 'the fix gives the upper card the earlier place');
  assert.deepEqual(['SD-1', 'SD-2', 'SD-5', 'SD-6'].map(k => after[k]), [0, 1, 4, 5], 'cards in no shared column keep their places');
});

test('a layout that reads another order than the engine is put right by the next save', async () => {
  const c = live.today.cards, xy = k => [c[k].x, c[k].y];
  const g = await graph(live.reported.order, c, { 'SD-1': [0, 0], 'SD-2': xy('SD-2'), 'SD-3': xy('SD-3'), 'SD-4': xy('SD-4'), 'SD-5': [2600, 0], 'SD-6': [2600, 200] });
  arrangeMove(g.id('SD-2'), [1552, 240], SIZE); // any card moved
  await settle();
  const p = g.places();
  assert.ok(p['SD-3'] < p['SD-4'], 'the card drawn higher now gets slots first');
  assert.ok(orderOf('SD-3') < orderOf('SD-4'));
});
