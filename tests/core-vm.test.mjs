// The view model: built once per draw, memoized until something changes, and its key signs everything the page shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S, invalidate, resetDraw } from '../web/core/store.js';
import { viewModel, counts } from '../web/core/vm.js';
import { load } from '../web/ctl/load.js';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';

const tickets = [T('P', null, 'running'), T('P-1', 'P', 'waiting', { updated: 1 }), T('P-2', 'P', 'ready'), T('Q', null, 'running'), T('Q-1', 'Q', 'ready')];
const details = { 'P-1': { id: 'P-1', entries: [Qe(1, { text: 'Pick one?' })] } };
const questions = [{ ticket: 'P-1', round: 1, at: 1, text: 'Pick one?', choices: [{ label: 'Yes' }, { label: 'No' }] }];
async function boot(route = { view: 'graph', id: null, tab: 'overview', ticket: null }) {
  makeEnv(engineRoutes({ tickets, details, questions }));
  S.r = { ...S.r, ...route };
  await load();
  resetDraw();
}

test('one build per draw: every part reads the same object, and each costly part is computed once', async () => {
  await boot();
  invalidate(); // a draw is asked for: a new version
  const b0 = counts.builds, g0 = counts.graph, a0 = counts.asks;
  const vm = viewModel();
  // what a graph draw reads, in the order it reads it
  void [vm.graph, vm.hits, vm.overlay, vm.pause, vm.graphView, vm.asks, vm.answered, vm.paneAsks(vm.outById.P), vm.paneAsks(vm.outById.P), vm.runsOf(vm.outById.P), vm.byId, vm.outById];
  assert.equal(viewModel(), vm, 'the same object for the same draw');
  assert.equal(counts.builds - b0, 1, 'one view model');
  assert.equal(counts.graph - g0, 1, 'the graph data once, however many parts use it');
  assert.equal(counts.asks - a0, 1, 'the open questions once');
  assert.equal(vm.paneAsks(vm.outById.P), vm.paneAsks(vm.outById.P), 'per-outcome questions are kept');
  assert.equal(vm.runsOf(vm.outById.P), vm.runsOf(vm.outById.P), 'per-outcome runs are kept');
  assert.deepEqual(vm.asks.map(a => a.t.id), ['P-1']);
});

test('a part nobody reads is never built', async () => {
  await boot();
  invalidate();
  const g0 = counts.graph, vm = viewModel();
  void vm.asks; void vm.needsN;
  assert.equal(counts.graph, g0, 'a page that does not show the graph does not build its data');
});

test('memo: nothing changed, same object; an invalidate or a ui change, a new one', async () => {
  await boot();
  const a = viewModel();
  assert.equal(viewModel(), a);
  invalidate();
  const b = viewModel();
  assert.notEqual(b, a, 'a new version is a new draw (and a new now)');
  assert.equal(viewModel(), b);
  S.gfind = 'q'; // no invalidate yet: the ui fingerprint still sees it
  assert.notEqual(viewModel(), b);
});

test('the key signs what you see: a check, a why, a question row, a stat, a pause, an entry, a notice', async () => {
  await boot();
  const key = () => { invalidate(); return viewModel().key; };
  const k0 = key();
  assert.equal(key(), k0, 'nothing changed: the same key, so load() skips the redraw');
  const changes = [
    () => { S.ci['P-1'] = { pr: 7, checks: [] }; }, () => { S.why['P-1'] = { text: 'because' }; }, () => { S.qrows = [...S.qrows, { ticket: 'Q-1', round: 1, text: 'More?' }]; },
    () => { S.stats = { ...(S.stats ?? {}), slots: { used: 1, total: 3 } }; }, () => { S.config = { paused: true }; }, () => { S.detail['P-1'] = { ...S.detail['P-1'], entries: [...S.detail['P-1'].entries, { kind: 'note', body: { text: 'x' } }] }; },
    () => { S.gmsg = 'Answered somewhere else first'; }, () => { S.roles = [{ id: 'r' }]; },
  ];
  let last = k0;
  for (const [i, change] of changes.entries()) { change(); const k = key(); assert.notEqual(k, last, `change ${i} moves the key`); last = k; }
});

test('the key ignores the clock and the connection: a poll that finds nothing new is not a redraw', async () => {
  await boot();
  invalidate(); const k = viewModel().key;
  S.lastOk = Date.now() + 5000; S.error = 'x'; invalidate();
  assert.equal(viewModel().key, k);
});

test('a load that finds the same engine state keeps the key, and one with a new question row changes it', async () => {
  const env = makeEnv(engineRoutes({ tickets, details, questions }));
  S.r = { ...S.r, view: 'graph' };
  await load(); invalidate();
  const k0 = viewModel().key;
  await load(); invalidate();
  assert.equal(viewModel().key, k0, 'the same answer, the same key');
  env.routes['GET questions?state=open&limit=1000'] = [...questions, { ticket: 'Q-1', round: 1, at: 2, text: 'And this?' }];
  await load(); invalidate();
  assert.notEqual(viewModel().key, k0, 'a new question row is a change');
});

test('the card ctx comes from the model: the open questions, the answers being read, a paused factory', async () => {
  await boot();
  invalidate();
  assert.ok(viewModel().ctx.asking.has('P-1'));
  assert.equal(viewModel().ctx.paused, false);
  S.config = { paused: true }; S.reading.set('P-1', { at: 1 }); invalidate();
  const { ctx } = viewModel();
  assert.equal(ctx.paused, true); assert.ok(ctx.reading.has('P-1'));
});

test('the finish time uses the typical run: one slow run of ten does not move it', async () => {
  await boot();
  const ms = m => m * 6e4;
  S.stats = { ...(S.stats ?? {}), claim_to_done: { last5: { ms: [ms(20), ms(1219), ms(10), ms(30), ms(25)], avg_ms: ms(261) }, prev5: { ms: [ms(15), ms(22), ms(18), ms(28), ms(12)], avg_ms: ms(19) } } };
  invalidate();
  assert.equal(viewModel().avgMs, ms(22), 'the middle value of the last ten timed runs, not the 261-minute average');
  S.stats = { ...S.stats, claim_to_done: { last5: { ms: [ms(20), ms(30)], avg_ms: ms(25) }, prev5: { ms: [], avg_ms: null } } };
  invalidate();
  assert.equal(viewModel().avgMs, ms(25), 'under three timed runs: the old average');
});

test('after a read the graph data is built while the window is idle, so the first click on the graph finds it held', async () => {
  makeEnv(engineRoutes({ tickets, details, questions }));
  S.r = { ...S.r, view: 'home', id: null, ticket: null };
  const g0 = counts.graph;
  await load();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(counts.graph > g0, 'the graph data was built in idle time, not on the click');
  resetDraw();
});
