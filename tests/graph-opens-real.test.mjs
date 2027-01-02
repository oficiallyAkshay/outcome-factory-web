import test from 'node:test';
import assert from 'node:assert/strict';
import { KEYS, kept, set, remove, getJson, setJson, isolate, isolated, session } from '../web/core/persist.js';
import { snapPack, snapUnpack, snapSmall, snapFits, madeUp } from '../web/model/status.js';
import { resolveRoute } from '../web/core/router.js';
import { parseHash, makeHash } from '../web/model/route.js';
import { graphHtml, graphLoadingHtml } from '../web/views/graph-chrome.js';
import { allTickets } from '../web/core/api.js';
import { S } from '../web/core/store.js';
import { restoreSnapshot } from '../web/ctl/load.js';
import { makeEnv, engineRoutes } from './fe-env.mjs';

const fakeStore = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, m }; };
const withStores = fn => { const had = [globalThis.localStorage, globalThis.sessionStorage]; const l = fakeStore(), s = fakeStore(); globalThis.localStorage = l; globalThis.sessionStorage = s; try { return fn(l, s); } finally { isolate(false); globalThis.localStorage = had[0]; globalThis.sessionStorage = had[1]; } };
const row = (id, stage, extra = {}) => ({ id, stage, title: `Made-up ${id}`, parent: null, ...extra });

test('the demo, the samples and the tour never write or read what the real page keeps', () => withStores((l, s) => {
  set(KEYS.snapshot, 'real'); set(KEYS.lastWs, 'apps'); setJson(KEYS.layout('all'), { a: [1, 2] });
  isolate();
  assert.equal(isolated(), true);
  for (const key of [KEYS.snapshot, KEYS.route, KEYS.tabRoutes, KEYS.lastWs, KEYS.layout('all')]) { assert.equal(set(key, 'demo'), false, `${key} is not written`); remove(key); }
  assert.equal(l.getItem(KEYS.snapshot), 'real', 'the saved real board stays');
  assert.equal(l.getItem(KEYS.lastWs), 'apps');
  assert.equal(kept(KEYS.snapshot), null, 'and the demo does not read it');
  assert.equal(kept(KEYS.lastWs), null);
  assert.deepEqual(getJson(KEYS.layout('all'), {}), {});
  assert.equal(set(KEYS.tourFrom, '#/home', session()), true, 'the tour still remembers its way back');
  assert.equal(s.getItem(KEYS.tourFrom), '#/home');
  isolate(false);
  assert.equal(kept(KEYS.snapshot), 'real');
}));

test('a real start drops a demo or samples board an older page saved, and keeps a real one', () => withStores(l => {
  const save = tickets => l.setItem(KEYS.snapshot, snapPack({ tickets, lanes: [], next: [], runs: [], stats: null }, 5));
  save([row('OF-90', 'running', { source: 'demo' }), row('OF-91', 'ready')]);
  assert.equal(restoreSnapshot(), false);
  assert.equal(l.getItem(KEYS.snapshot), null, 'the demo board is removed from the store');
  save([row('S-1', 'ready', { source: 'sample' })]);
  assert.equal(restoreSnapshot(), false);
  save([row('R-1', 'running'), row('R-2', 'ready', { parent: 'R-1' })]);
  assert.equal(restoreSnapshot(), true);
  assert.deepEqual(S.tickets.map(t => t.id), ['R-1', 'R-2']);
  assert.equal(madeUp(S.tickets), false);
}));

test('a board too big to keep whole keeps its open work, so a restart draws the last real graph at once', () => {
  const open = [row('O-1', 'running'), row('O-1a', 'done', { parent: 'O-1' }), row('O-2', 'waiting')];
  const old = Array.from({ length: 3000 }, (_, i) => [row(`C-${i}`, 'done'), row(`C-${i}a`, 'done', { parent: `C-${i}`, body: 'x'.repeat(900) })]).flat();
  const board = [...open, ...old];
  assert.equal(snapFits({ tickets: board }), false, 'the whole board does not fit');
  const small = snapSmall(board);
  assert.deepEqual(small.map(t => t.id), ['O-1', 'O-1a', 'O-2'], 'the open outcomes and their tickets stay; closed history goes');
  assert.equal(snapFits({ tickets: small }), true);
  assert.deepEqual(snapUnpack(snapPack({ tickets: small, lanes: [], next: [], runs: [], stats: null }, 7)).tickets.length, 3);
});

test('a graph address with a workstream the board does not have opens one it has', () => {
  const model = { outs: [], ws: () => 'apps', hasWs: id => ['apps', 'rest'].includes(id) };
  assert.equal(makeHash(resolveRoute(parseHash('#/graph/@games'), model)), '#/graph/@apps');
  assert.equal(makeHash(resolveRoute(parseHash('#/graph/@rest'), model)), '#/graph/@rest', 'a real one stays');
});

test('the ticket pages are read together, in order, and a page past the end costs nothing', async () => {
  const routes = {};
  for (let off = 0; off < 2500; off += 500) routes[`GET tickets?limit=500&offset=${off}`] = Array.from({ length: 500 }, (_, i) => ({ id: `T${off + i}` }));
  routes['GET tickets?limit=500&offset=2500'] = [{ id: 'last' }];
  const env = makeEnv(routes);
  const all = await allTickets();
  assert.equal(all.length, 2501);
  assert.deepEqual(all.slice(498, 502).map(t => t.id), ['T498', 'T499', 'T500', 'T501'], 'in the engine\'s order');
  assert.equal(all.at(-1).id, 'last');
  assert.equal(env.calls.length, 9, 'one page, then two batches of four; the unrouted pages past the end are dropped');
});

const outcome = (i, extra = {}) => ({ id: `o:${i}`, kind: 'outcome', key: `O-${i}`, title: `Made-up ${i}`, stage: 'open', asks: 0, d: 0, n: 1, lines: [], live: [], left: [], ...extra });

test('before the first card the graph shows the shape of the graph with its tools, marked busy, and no made-up title', () => {
  const loading = graphLoadingHtml();
  assert.match(loading, /class="gskel" role="status" aria-busy="true"/);
  assert.equal((loading.match(/class="gsk-c unread" data-reading="an outcome"/g) ?? []).length, 3, 'three held boxes, each with its own Reading word');
  assert.doesNotMatch(loading, /gsk-lane/, 'no lane placeholders: held boxes only');
  assert.match(loading, /role="toolbar" aria-label="Graph tools"/);
  assert.doesNotMatch(loading.replace(/<span class="gz"[^>]*>.*?<\/span>/, '').replace(/<kbd>.*?<\/kbd>/g, '').replace(/<[^>]+>/g, ' '), /OF-|\d/, 'no title, number or state is made up');
  // The read is not finished and nothing is drawn yet: placeholders, never an empty-board line.
  const html = graphHtml({ nodes: [], links: [], columns: [] }, { read: false });
  assert.match(html, /class="gskel"/);
  assert.doesNotMatch(html, /gempty/);
  // With cards the placeholders stay in the page until the canvas has drawn its first card, then the style hides them.
  assert.match(graphHtml({ nodes: [outcome(1)], links: [], columns: [] }, { read: true }), /class="gskel"/);
});

test('the zero state shows only after a finished read, with its own line and action for each case', () => {
  const none = { nodes: [], links: [], columns: [] };
  const a = graphHtml(none, { read: true });
  assert.match(a, /No outcomes yet/); assert.match(a, /href="#\/new"/); assert.doesNotMatch(a, /gskel/);
  const b = graphHtml(none, { read: true, ws: 'apps', ownDone: true });
  assert.match(b, /No open outcomes here/); assert.match(b, /data-act="ghidedone"/); assert.match(b, /href="#\/new"/);
  const b2 = graphHtml(none, { read: true, ws: 'apps' });
  assert.match(b2, /No open outcomes here/); assert.match(b2, /Nothing is filed in this workstream yet/); assert.match(b2, /href="#\/new"/); assert.doesNotMatch(b2, /ghidedone/);
  const c = graphHtml(none, { read: true, hideDone: true, anyDone: true });
  assert.match(c, /Hide done is hiding every outcome/); assert.match(c, /data-act="ghidedone"/); assert.match(c, /Show done outcomes/);
  const c2 = graphHtml(none, { read: true, ws: 'apps', hideDone: true, ownDone: true });
  assert.match(c2, /Hide done is hiding every outcome/);
  assert.doesNotMatch(graphHtml(none, { read: false, hideDone: true, anyDone: true }), /Hide done is hiding|No outcomes/);
});

test('a start with no saved board reads closed tickets short first, draws, then reads the history in full without moving a card', async () => {
  const { load } = await import('../web/ctl/load.js');
  const full = [row('R-1', 'running'), row('R-1a', 'done', { parent: 'R-1' }), row('C-1', 'done')];
  const short = [full[0], { ...full[1], short: true }, { ...full[2], short: true }];
  const env = makeEnv({ ...engineRoutes({ tickets: full }), 'GET tickets?limit=500&offset=0&closed=short': short });
  S.tickets = null; S.lightRows = false;
  await load();
  assert.deepEqual(env.calls.filter(c => c.path.includes('tickets?')).map(c => c.path), ['tickets?limit=500&offset=0&closed=short'], 'the first read is the light one');
  assert.deepEqual(S.tickets.map(t => t.id), ['R-1', 'R-1a', 'C-1'], 'the cards are there');
  await new Promise(r => setTimeout(r, 30));
  assert.ok(env.calls.some(c => c.path === 'tickets?limit=500&offset=0'), 'the history is read in full after the draw');
  assert.equal(S.tickets.some(t => t.short), false, 'every short row is a full row now');
  assert.deepEqual(S.tickets.map(t => t.id), ['R-1', 'R-1a', 'C-1'], 'same cards in the same order');
});

test('each start records one draw row, from opening to the first real card, and none from a hidden window', async () => {
  const { configureTimes, heldRows, clearRows, firstCard, resetFirstCard } = await import('../web/core/times.js');
  const rafs = []; let hidden = false;
  const mem = new Map(), store = () => ({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) });
  const set1 = () => { configureTimes({ store, now: () => 640, wall: () => 5, hidden: () => hidden, after: () => ({ unref() {} }), raf: f => rafs.push(f) }); clearRows(); resetFirstCard(); };
  set1(); firstCard({ view: 'graph' }); firstCard({ view: 'graph' }); rafs.splice(0).forEach(f => f());
  assert.deepEqual(heldRows().map(({ kind, what, ms, ok }) => ({ kind, what, ms, ok })), [{ kind: 'draw', what: 'graph/first-card', ms: 640, ok: true }], 'one row, however many frames paint a card');
  hidden = true; set1(); firstCard(); rafs.splice(0).forEach(f => f());
  assert.deepEqual(heldRows(), []);
});

test('a window that opened on Home writes no first-card row when the graph draws later, and one that opened on the graph still does', async () => {
  const { configureTimes, heldRows, clearRows, firstCard, drawn, resetFirstCard } = await import('../web/core/times.js');
  const rafs = [];
  const mem = new Map(), store = () => ({ getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) });
  const set1 = () => { configureTimes({ store, now: () => 13800, wall: () => 5, hidden: () => false, after: () => ({ unref() {} }), raf: f => rafs.push(f) }); clearRows(); resetFirstCard(); };
  set1(); drawn({ view: 'home' }); firstCard({ view: 'graph' }); rafs.splice(0).forEach(f => f());
  assert.deepEqual(heldRows(), [], 'the 13.8 s between the page start and a later visit to the graph is nobody\'s wait');
  set1(); firstCard({ view: 'graph' }); drawn({ view: 'graph' }); rafs.splice(0).forEach(f => f());
  assert.deepEqual(heldRows().map(r => r.what), ['graph/first-card'], 'a window opened on the graph gives its row');
});
