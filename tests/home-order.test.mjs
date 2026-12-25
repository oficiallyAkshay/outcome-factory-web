// The owner's order of the work streams: Home's rows and the graph's workstream picker list them in the order the engine keeps
// (PUT /api/lanes/order), and a drag or an arrow key on a row's grip sets it.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeLanes, inOrder, moveIn } from '../web/model/lanes.js';
import { homeData } from '../web/model/home.js';
import { homeHtml } from '../web/views/home.js';
import { liveData, demoData } from '../web/model/home-data.js';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';
import { graphHtml } from '../web/views/graph-chrome.js';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import '../web/ctl/lanes.js';
import { load } from '../web/ctl/load.js';
import { makeEnv, engineRoutes, T } from './fe-env.mjs';

// Captured from the engine's main: GET /api/lanes, PUT /api/lanes/order saved and refused.
const LIVE = JSON.parse(readFileSync(new URL('./fixtures/lane-order-live.json', import.meta.url), 'utf8'));
const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => { delete globalThis.document; return wait(20); });

const DAY = 864e5, now = 100 * DAY;
const out = (id, lane, o = {}) => ({ id, title: `Outcome ${id}`, head: { id, lane, updated: now - DAY }, kids: [{ id: `${id}-1`, stage: 'ready' }], asks: o.asks ?? [], live: o.live ?? [], reached: false, updated: now - DAY });

test('Home lists the work streams in the engine\'s order, also when a later one needs you or runs', () => {
  const cfg = normalizeLanes(LIVE.saved.json).cfg; // Site, Engine, rest, App
  const outs = [out('E', 'Engine', { asks: [{ id: 'E-1' }] }), out('A', 'App'), out('S', 'Site'), out('R', 'nowhere', { live: [{ t: { id: 'R-1' } }] })];
  const tally = homeData(outs, { laneCfg: cfg });
  assert.deepEqual(tally.streams.map(s => s.id), ['Site', 'Engine', 'rest', 'App'], 'the saved order, not needs-you first');
  const tickets = cfg.lanes.map(l => ({ id: `${l.id}-1`, lane: l.id, job: 'build', intent: 'open', stage: 'ready', blockers: [], rank: 0 }));
  const D = liveData({ tickets, asking: new Set(['Engine-1']), laneCfg: cfg, cells: { local: [], limits: {} }, meters: null, ends: null, tally: tally.streams, now });
  const h = homeHtml(D, { now });
  assert.deepEqual([...h.matchAll(/class="hx-row [^"]*" data-ws="([^"]+)"/g)].map(m => m[1]), ['Site', 'Engine', 'rest', 'App'], 'rows in that order');
  assert.match(h, /<button type="button" class="hgrip" id="hgrip-Site" data-act="hmove" data-id="Site" aria-label="Move Site: drag, or press the up or down arrow"/, 'each row has a grip with a name');
  assert.match(h, /class="hx-row needs" data-ws="Engine"/, 'a row keeps its state mark');
  assert.doesNotMatch(homeHtml(liveData({ tickets, laneCfg: { lanes: cfg.lanes.slice(0, 1) }, cells: { local: [], limits: {} }, tally: [], now }), { now }), /class="hgrip"/, 'one stream: nothing to reorder');
  assert.doesNotMatch(homeHtml(demoData(now), { now }), /class="hgrip"/, 'sample data: nothing to keep');
});

test('the graph\'s workstream picker lists the streams in the same order as Home', () => {
  const cfg = normalizeLanes(LIVE.saved.json).cfg;
  const ts = ['Engine', 'App', 'Site', 'rest'].map(l => T(`${l[0]}-1`, null, 'ready', { lane: l, job: 'review', order: 0, intent: 'open', kind: 'work', blockers: [], body: 'Done when\n- a\n' }));
  const gd = graphData(outcomes(ts, { now: 10 }), { now: 10, lanes: cfg, ws: 'Engine' });
  const h = graphHtml(gd, { ws: 'Engine' });
  const picker = [...h.match(/<div class="wslist">[^]*?<\/div><\/details>/)[0].matchAll(/href="#\/graph\/@([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(picker, ['Site', 'rest', 'App'], 'every stream but the open one');
  assert.deepEqual(picker, homeData(outcomes(ts, { now: 10 }), { laneCfg: cfg }).streams.map(s => s.id).filter(id => id !== 'Engine'), 'the order Home shows');
});

test('a move among the shown rows keeps every hidden stream in its place', () => {
  assert.deepEqual(moveIn(['a', 'b', 'c', 'd'], ['a', 'c', 'd'], 'd', 0), ['d', 'b', 'a', 'c'], 'b has no outcome and stays second');
  assert.deepEqual(moveIn(['a', 'b', 'c'], ['a', 'b', 'c'], 'a', 9), ['b', 'c', 'a']);
  assert.deepEqual(inOrder({ lanes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }, ['c', 'a']).lanes.map(l => l.id), ['c', 'a', 'b'], 'a lane the order leaves out goes last');
});

// A fake page with Home's rows, each 60 px high from y = 0, and the document listeners a drag adds.
function page(ids) {
  const ls = {};
  globalThis.document = {
    querySelectorAll: () => S.laneCfg.lanes.filter(l => ids.includes(l.id)).map((l, i) => ({ dataset: { ws: l.id }, getBoundingClientRect: () => ({ top: i * 60, height: 60 }) })),
    addEventListener: (t, f) => { ls[t] = f; }, removeEventListener: t => { delete ls[t]; },
  };
  return ls;
}
const grip = (type, id, more = {}) => dispatcher.dispatch(type, { target: { closest: sel => (sel === '[data-act]' ? { dataset: { act: 'hmove', id } } : null) }, button: 0, preventDefault() {}, stopPropagation() {}, ...more });
const ids = () => S.laneCfg.lanes.map(l => l.id);

test('a drag on a grip shows the new order as it moves and keeps it in the engine on the drop', async () => {
  await wait(25);
  let lanes = structuredClone(LIVE.before.json), during = null;
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running')], extra: { 'GET lanes': () => lanes, 'PUT lanes/order': body => { during = ids(); lanes = structuredClone(LIVE.saved.json); assert.deepEqual(body.ids, LIVE.saved.json.lanes.map(l => l.id)); return lanes; } } }));
  env.loc.hash = '#/';
  await load();
  const ls = page(['Engine', 'App', 'Site', 'rest']);
  grip('pointerdown', 'Site');
  assert.equal(S.hdrag.id, 'Site');
  ls.pointermove({ clientY: 10 }); // above the middle of Engine, the top row
  assert.deepEqual(ids(), ['Site', 'Engine', 'App', 'rest'], 'drawn at once, before the drop');
  ls.pointermove({ clientY: 100 }); // past Engine only
  assert.deepEqual(ids(), ['Engine', 'Site', 'App', 'rest']);
  ls.pointermove({ clientY: 10 });
  assert.equal(env.sent('PUT', /^lanes/).length, 0, 'nothing is sent while the drag goes on');
  await ls.pointerup({ type: 'pointerup' }); await wait(30);
  assert.deepEqual(env.sent('PUT', /^lanes/).map(c => [c.path, c.body]), [['lanes/order', { ids: ['Site', 'Engine', 'App', 'rest'] }]], 'every lane id once');
  assert.deepEqual(during, ['Site', 'Engine', 'App', 'rest'], 'the new order shows while the engine answers');
  assert.equal(S.hdrag, null);
  assert.equal(S.lorder, null);
  assert.deepEqual(ids(), ['Site', 'Engine', 'rest', 'App'], 'after the write, the order the engine reads back');
  assert.ok(!ls.pointermove, 'the drag leaves no listener');
});

test('the up or down arrow on a grip moves its stream one place; a refused order goes back and says why', async () => {
  await wait(25);
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running')], extra: { 'GET lanes': structuredClone(LIVE.before.json), 'PUT lanes/order': { status: 400, json: LIVE.refused.json } } }));
  env.loc.hash = '#/';
  await load();
  page(['Engine', 'App', 'Site', 'rest']);
  grip('keydown', 'Engine', { key: 'ArrowUp' });
  assert.equal(env.sent('PUT', /^lanes/).length, 0, 'the top row goes no higher');
  await grip('keydown', 'App', { key: 'ArrowUp' }); await wait(30);
  assert.deepEqual(env.sent('PUT', /^lanes/).map(c => c.body), [{ ids: ['App', 'Engine', 'Site', 'rest'] }]);
  assert.deepEqual(ids(), ['Engine', 'App', 'Site', 'rest'], 'refused: the engine\'s order');
  assert.equal(S.hmsg, `Could not keep the new order: ${LIVE.refused.json.error}`);
  assert.equal(grip('keydown', 'App', { key: 'Enter' }), false, 'another key is not the grip\'s');
});

test('a saved order stays after a reload: the engine reads it back after a restart', () => {
  assert.deepEqual(LIVE.reloadedAfterRestart.json.lanes.map(l => l.id), LIVE.saved.json.lanes.map(l => l.id));
  assert.deepEqual(homeData([out('S', 'Site'), out('E', 'Engine')], { laneCfg: normalizeLanes(LIVE.reloadedAfterRestart.json).cfg }).streams.map(s => s.id), ['Site', 'Engine']);
});

test('twenty drags in a row, each with a live read and the last save still on its way, each end in the place shown', async () => {
  await wait(25);
  let lanes = structuredClone(LIVE.before.json);
  const names = lanes.lanes.map(l => l.id);
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running')], extra: { 'GET lanes': () => lanes, 'PUT lanes/order': async body => { await wait(15); lanes = { ...lanes, lanes: body.ids.map(id => lanes.lanes.find(l => l.id === id)) }; return lanes; } } }));
  env.loc.hash = '#/';
  await load();
  const ls = page(names);
  for (let i = 0; i < 20; i++) {
    const id = names[i % names.length], top = ids().filter(x => x !== id), row = (i % 2) * 60 * (names.length - 1) + 10; // alternately to the top and the bottom
    grip('pointerdown', id);
    assert.ok(S.lorder, 'the held order is kept from the press, so a read of the engine cannot undo it');
    ls.pointermove({ clientY: row });
    const shown = ids();
    await load(); // a live update while the pointer is down
    assert.deepEqual(ids(), shown, `drag ${i}: a live read leaves the order shown`);
    ls.pointermove({ clientY: row });
    assert.deepEqual(ids(), shown, `drag ${i}: the row stays at the place shown`);
    await ls.pointerup({ type: 'pointerup' });
    assert.deepEqual(ids(), shown, `drag ${i}: the drop keeps the place shown`);
    if (i % 3) await wait(30); // some drags start while the save before is still on its way
    assert.equal(top.length, names.length - 1);
  }
  await wait(60);
  assert.deepEqual(ids(), lanes.lanes.map(l => l.id), 'the engine ends with the order shown');
});

test('the held row, its landing place and the grip show their states', () => {
  const css = readFileSync(new URL('../web/home.css', import.meta.url), 'utf8');
  assert.match(css, /\.hgrip \{[^}]*width:var\(--s5\)/, 'the press area is 24 px wide');
  assert.match(css, /\.hgrip:hover \{[^}]*background/, 'hover marks the grip');
  assert.match(css, /\.hx-row\.moving \{[^}]*box-shadow/, 'the held row lifts');
  assert.match(css, /\.hx-row\.moving::before/, 'the landing place is marked');
});
