// A save shows its new state on the click, before the engine answers (here: an engine that holds its answer, as one that takes 3 seconds
// does), comes back with its reason when the engine refuses, waits when the engine is away and goes once when it is back.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { load } from '../web/ctl/load.js';
import { submitAnswer } from '../web/ctl/answer.js';
import { outcomePause, pauseLane } from '../web/ctl/pause.js';
import { slotsWrite, orderWrite } from '../web/ctl/lanes.js';
import { linkNodes } from '../web/ctl/graph.js';
import { viewModel } from '../web/core/vm.js';
import { send, resumeSaves, closeWindow, retryNow, WAITS } from '../web/core/save.js';
import { KEYS, getJson } from '../web/core/persist.js';
import { makeEnv, engineRoutes, T, Qe, later } from './fe-env.mjs';

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
afterEach(async () => { closeWindow(); mem.clear(); await wait(20); });

const lanes = () => ({ lanes: [{ id: 'w', mode: 'live', slots: 1, values: [] }, { id: 'x', mode: 'live', slots: 1, values: [] }] });
const one = (extra = {}, tickets = [T('P', null, 'ready', { job: 'outcome', lane: 'w' }), T('P-1', 'P', 'ready')]) => makeEnv(engineRoutes({ tickets, extra: { 'GET lanes': lanes(), ...extra } }));
const slots = id => S.laneCfg.lanes.find(l => l.id === id).slots;
const mode = id => S.laneCfg.lanes.find(l => l.id === id).mode;

// ---- Each kind of save: the new state is there before the engine answers ----
test('a sign shows at once while the engine holds its answer', async () => {
  const gate = later(); one({ 'PUT tickets/P/sign': () => gate.p }); await load();
  const done = outcomePause('P', 'on');
  assert.equal(S.tickets.find(t => t.id === 'P').signed, true);
  gate.resolve({ id: 'P', signed: true }); await done;
});
test('a pause of a workstream shows at once', async () => {
  const gate = later(); one({ 'POST lanes/w': () => gate.p }); await load();
  const done = pauseLane('pause', 'w');
  assert.equal(mode('w'), 'off');
  assert.equal(mode('x'), 'live');
  gate.resolve({}); await done;
});
test('a slot count shows at once', async () => {
  const gate = later(); one({ 'POST lanes/w': () => gate.p }); await load();
  const done = slotsWrite('w', 3);
  assert.equal(slots('w'), 3);
  gate.resolve({}); await done;
});
test('a move of a workstream shows at once', async () => {
  const gate = later(); one({ 'PUT lanes/order': () => gate.p }); await load();
  const done = orderWrite(['x', 'w'], ['w', 'x']);
  assert.deepEqual(S.laneCfg.lanes.map(l => l.id), ['x', 'w']);
  gate.resolve({}); await done;
});
test('a line edit shows at once', async () => {
  const gate = later();
  const board = [T('A', null, 'ready', { job: 'outcome', lane: 'w', order: 0 }), T('a1', 'A', 'ready'), T('B', null, 'ready', { job: 'outcome', lane: 'w', order: 1 }), T('b1', 'B', 'ready')];
  one({ 'PUT tickets/B/blockers': () => gate.p }, board); await load();
  S.r = { ...S.r, view: 'graph', ws: 'w', id: null, ticket: null };
  const node = key => viewModel().graph.nodes.find(n => n.key === key);
  const done = linkNodes({ blocker: node('A'), blocked: node('B') });
  assert.ok(viewModel().graph.links.some(l => l.source === node('A').id && l.target === node('B').id));
  gate.resolve({}); await done;
});
test('an answer shows as given at once', async () => {
  const gate = later();
  one({ 'GET tickets/P-1': { id: 'P-1', entries: [Qe(1)] }, 'POST tickets/P-1/answer': () => gate.p, 'GET questions?state=open&limit=1000': [{ ticket: 'P-1', round: 1, at: 1, text: 'Which?', choices: [{ label: 'Yes' }, { label: 'No' }] }] },
    [T('P', null, 'running'), T('P-1', 'P', 'waiting')]);
  await load(); S.pick['P-1'] = 'A';
  const done = submitAnswer('P-1', '', { where: 'page' });
  assert.equal(S.answered[0]?.id, 'P-1');
  assert.ok(S.reading.has('P-1'));
  gate.resolve({ ok: true }); await done;
});

// ---- A refusal puts the old state back and shows the reason ----
test('a refused slot count goes back and says why', async () => {
  one({ 'POST lanes/w': { status: 409, json: { error: 'no more slots' } } }); await load();
  await slotsWrite('w', 5);
  assert.equal(slots('w'), 1);
  assert.match(S.hmsg, /Could not set the slots of w: no more slots/);
});
test('a refused pause goes back and says why', async () => {
  one({ 'POST lanes/w': { status: 409, json: { error: 'locked' } } }); await load();
  await pauseLane('pause', 'w');
  assert.equal(mode('w'), 'live');
  assert.match(S.hmsg, /Could not pause w: locked/);
});
test('a refused sign goes back and says why', async () => {
  one({ 'PUT tickets/P/sign': { status: 409, json: { error: 'a run is live' } } }); await load();
  await outcomePause('P', 'on');
  assert.notEqual(S.tickets.find(t => t.id === 'P').signed, true);
  assert.match(S.hmsg, /Could not put the sign on P: a run is live/);
});
test('a refused move of a workstream goes back and says why', async () => {
  one({ 'PUT lanes/order': { status: 409, json: { error: 'order is held' } } }); await load();
  await orderWrite(['x', 'w'], ['w', 'x']);
  assert.deepEqual(S.laneCfg.lanes.map(l => l.id), ['w', 'x']);
  assert.match(S.hmsg, /Could not keep the new order: order is held/);
});
test('a refused line goes back and says why', async () => {
  const board = [T('A', null, 'ready', { job: 'outcome', lane: 'w', order: 0 }), T('a1', 'A', 'ready'), T('B', null, 'ready', { job: 'outcome', lane: 'w', order: 1 }), T('b1', 'B', 'ready')];
  one({ 'PUT tickets/B/blockers': { status: 409, json: { error: 'would loop' } } }, board); await load();
  S.r = { ...S.r, view: 'graph', ws: 'w', id: null, ticket: null };
  const node = key => viewModel().graph.nodes.find(n => n.key === key);
  await linkNodes({ blocker: node('A'), blocked: node('B') });
  assert.equal(viewModel().graph.links.some(l => l.source === node('A').id && l.target === node('B').id), false);
  assert.match(S.linkErr, /Could not link: would loop/);
});
test('a refused answer leaves the question open with its words, and says why', async () => {
  one({ 'GET tickets/P-1': { id: 'P-1', entries: [Qe(1)] }, 'POST tickets/P-1/answer': { status: 400, json: { error: 'bad round' } }, 'GET questions?state=open&limit=1000': [{ ticket: 'P-1', round: 1, at: 1, text: 'Which?', choices: [{ label: 'Yes' }] }] },
    [T('P', null, 'running'), T('P-1', 'P', 'waiting')]);
  await load(); S.pick['P-1'] = 'A';
  await submitAnswer('P-1', 'my words', { where: 'page' });
  assert.equal(S.answered.some(a => a.id === 'P-1'), false);
  assert.equal(S.reading.has('P-1'), false);
  assert.equal(S.draft['P-1'], 'my words');
  assert.match(S.sent.msg, /bad round/);
});

// ---- The key, the second click, the engine away, the window closed and opened ----
test('a save carries one idempotency-key, the same when it is sent again; a second click while it is on its way sends nothing', async () => {
  let n = 0;
  const env = one({ 'POST lanes/w': () => (++n === 1 ? new Error('network') : {}) }); await load();
  const a = slotsWrite('w', 2), b = slotsWrite('w', 2);
  await wait(10);
  assert.equal(S.saveWaits[Object.keys(S.saveWaits)[0]], true, 'the control says the save waits');
  assert.equal(S.hmsg, WAITS);
  retryNow(); await a; await b;
  const sent = env.sent('POST', /^lanes\/w$/);
  assert.equal(sent.length, 2, 'one try that did not reach the engine, one that did');
  assert.ok(sent[0].key && sent[0].key === sent[1].key, 'the same key');
  assert.deepEqual(S.saveWaits, {});
  assert.equal(S.hmsg, null);
});
test('a save that waits when the window closes is sent once when the window opens, with its key', async () => {
  let up = false;
  const env = one({ 'PUT tickets/P/sign': () => (up ? { id: 'P', signed: true } : new Error('down')) }); await load();
  outcomePause('P', 'on'); await wait(10);
  const kept = getJson(KEYS.saveQueue);
  assert.equal(kept.length, 1, 'kept in the window storage');
  const first = env.sent('PUT', /sign/)[0].key;
  closeWindow(); up = true;
  await resumeSaves(); await resumeSaves();
  const sent = env.sent('PUT', /sign/);
  assert.equal(sent.length, 2, 'the try that failed and one send after the window opened');
  assert.equal(sent[1].key, first);
  assert.deepEqual(getJson(KEYS.saveQueue), []);
});
test('an answer the owner typed is never lost while the engine is away', async () => {
  let up = false;
  one({ 'GET tickets/P-1': { id: 'P-1', entries: [Qe(1)] }, 'POST tickets/P-1/answer': () => (up ? { ok: true } : new Error('down')), 'GET questions?state=open&limit=1000': [{ ticket: 'P-1', round: 1, at: 1, text: 'Which?', choices: [{ label: 'Yes' }] }] },
    [T('P', null, 'running'), T('P-1', 'P', 'waiting')]);
  await load(); S.pick['P-1'] = 'A';
  const done = submitAnswer('P-1', 'typed words', { where: 'page' });
  await wait(10);
  assert.equal(getJson(KEYS.saveQueue)[0].body.text, 'typed words');
  up = true; retryNow(); await done;
  assert.deepEqual(getJson(KEYS.saveQueue), []);
});
test('send answers a refusal as an error and leaves nothing waiting', async () => {
  one({ 'PUT config': { status: 422, json: { error: 'no' } } });
  await assert.rejects(send('config', { x: 1 }, 'PUT'), /no/);
  assert.deepEqual(S.saveWaits, {});
});
test('a saved-writes value that is not a list stops nothing', async () => {
  one({}); await load();
  mem.set(KEYS.saveQueue, '{"a":1}');
  await resumeSaves();
  mem.set(KEYS.saveQueue, '"text"');
  await resumeSaves();
  assert.ok(S.tickets, 'the page still reads the engine');
});
