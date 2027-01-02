// The two planted questions of the chat press: drawn as real questions when the page is opened for the press, never otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { derive } from '../web/core/model.js';
import { viewModel } from '../web/core/vm.js';
import { needsHtml } from '../web/views/question.js';
import { planted, plantFlag, PLANTED_IDS } from '../web/model/chat-plant.js';
import { T } from './fe-env.mjs';

const load = on => {
  S.tickets = [T('OF-7', null, 'waiting', {})];
  S.detail = { 'OF-7': { id: 'OF-7', entries: [{ kind: 'question', round: 1, at: 1, body: { text: 'Which way?' } }] } };
  S.detailAt = {}; S.asking = new Set(['OF-7']); S.answered = []; S.chatPlant = on; S.outs = null;
  derive(S);
  return viewModel(S);
};
const html = (vm, sel = 'OF-7') => needsHtml(vm.asks, { sel, detail: vm.detail, pick: [], draft: '', chat: () => ({ open: false, has: false }) });

test('the press flag is read from the address only', () => {
  assert.equal(plantFlag('?chatPlant=1'), true);
  assert.equal(plantFlag('?demo'), false);
  assert.equal(plantFlag(''), false);
  assert.deepEqual(planted(false), { tickets: [], detail: {} });
});
test('with the flag off, no list holds a planted question', () => {
  const vm = load(false);
  assert.deepEqual(vm.asks.map(a => a.t.id), ['OF-7']);
  assert.ok(!html(vm).includes('planted-chat'));
  assert.ok(!(vm.graph.nodes ?? []).some(n => PLANTED_IDS.includes(n.key)));
  assert.ok(!PLANTED_IDS.some(id => id in S.detail));
});
test('with the flag on, the Needs page draws both with the real card and Chat button', () => {
  const vm = load(true);
  const ids = vm.asks.map(a => a.t.id);
  for (const id of PLANTED_IDS) assert.ok(ids.includes(id), id);
  const h = html(vm, 'planted-chat-open');
  assert.match(h, /data-question="planted-chat-open"/);
  assert.match(h, /data-chat-open/);
  assert.ok(vm.openIds.includes('planted-chat-closed'));
});
test('with the flag on, the graph holds a card for each planted question', () => {
  const vm = load(true);
  const card = vm.graph.nodes.find(n => n.key === 'planted-chat');
  assert.ok(card, 'a planted card');
  assert.equal(card.asks, 2);
});
test('with the flag on, the graph opens the planted question beside its card', () => {
  const vm = load(true);
  S.r = { view: 'graph', id: null, tab: null, ticket: null };
  const o = viewModel(S).overlay;
  assert.equal(o?.id, 'planted-chat-open');
  S.r = { view: 'home', id: null, tab: null, ticket: null };
});
test('with the flag on, the page goes from the closed planted question to the open one with no reload and shows no closed note', () => {
  const vm = load(true);
  const first = html(vm, 'planted-chat-closed');
  assert.match(first, /data-question="planted-chat-closed"/);
  assert.match(first, /data-chat-open/);
  const next = html(vm, 'planted-chat-open'); // same model, same flag: the press only changes the selection
  assert.match(next, /data-question="planted-chat-open"/);
  assert.match(next, /data-chat-open/);
  assert.ok(!first.includes('data-chat-closed') && !next.includes('data-chat-closed'));
});
test('with the flag on, the graph with the engine lanes and a saved work stream still holds the planted card and opens its question', () => {
  const vm0 = load(true);
  S.laneCfg = { key: 'k', lanes: [{ id: 'web', mode: 'live', catchAll: false }, { id: 'api', mode: 'live', catchAll: false }] };
  S.r = { view: 'graph', id: null, tab: null, ticket: null, ws: 'web' };
  const vm = viewModel(S);
  assert.ok(vm0 && vm.graph.nodes.some(n => n.key === 'planted-chat'), 'a planted node');
  assert.equal(vm.overlay?.id, 'planted-chat-open');
  S.laneCfg = null; S.r = { view: 'home', id: null, tab: null, ticket: null };
});
test('with the flag off, the engine lanes and a saved work stream draw no planted card', () => {
  load(false);
  S.laneCfg = { key: 'k', lanes: [{ id: 'web', mode: 'live', catchAll: true }] };
  S.r = { view: 'graph', id: null, tab: null, ticket: null, ws: 'web' };
  assert.ok(!viewModel(S).graph.nodes.some(n => n.key === 'planted-chat'));
  S.laneCfg = null; S.r = { view: 'home', id: null, tab: null, ticket: null };
});
test('with the flag on and the ticket list not yet loaded, the Needs list already holds both planted questions', () => {
  load(true);
  S.tickets = null; S.tv = null;
  derive(S);
  const vm = viewModel(S);
  assert.deepEqual(PLANTED_IDS.filter(id => !vm.asks.some(a => a.t.id === id)), []);
  assert.match(html(vm, 'planted-chat-open'), /data-question="planted-chat-open"/);
});
