// The graph controller: picking, the beacon, the question badge, Full page, Find; and what the graph pane and the question box show.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { S, drawWaiting } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { askState } from '../web/core/model.js';
import { graphSideHtml } from '../web/draw.js';
import { pickNode, planPick, planOpen, openNode, flyNeeds, onCardOpen } from '../web/ctl/graph.js';
import { load } from '../web/ctl/load.js';
import { applyRoute } from '../web/ctl/nav.js';
import { makeEnv, keepOutcomesPage, engineRoutes, T, Qe } from './fe-env.mjs';
import { viewModel } from '../web/core/vm.js';

keepOutcomesPage(); // these cover the Outcomes page itself, which only the tour still shows

const realSetTimeout = globalThis.setTimeout, held = [];
globalThis.setTimeout = (fn, ms) => { held.push([fn, ms]); return held.length; };
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(25));

const tickets = [T('P', null, 'running'), T('P-1', 'P', 'waiting', { updated: 1 }), T('P-2', 'P', 'ready'), T('Q', null, 'running'), T('Q-1', 'Q', 'ready')];
const details = { 'P-1': { id: 'P-1', entries: [Qe(1, { text: 'Pick one?' })] } };
const questions = [{ ticket: 'P-1', round: 1, at: 1, text: 'Pick one?', choices: [{ label: 'Yes' }, { label: 'No' }] }];
async function graph(hash = '#/graph', extra = {}) {
  await wait(30); // the reads the last scenario started have ended
  const env = makeEnv(engineRoutes({ tickets, details, questions, extra }));
  env.loc.hash = hash; applyRoute(); await load();
  return env;
}
const el = (act, extra = {}) => ({ dataset: { act }, tagName: 'BUTTON', closest: () => null, ...extra });
const click = (act, extra) => { const e = { target: { closest: sel => (sel === '[data-act]' ? el(act, extra) : null) }, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {} }; dispatcher.dispatch('click', e); return e; };

test('the beacon goes to the next node that asks you, in turn; an outcome card shows its question with no pane over it', async () => {
  const env = await graph('#/graph');
  flyNeeds();
  assert.equal(S.r.ticket, 'P', 'the card that asks');
  assert.equal(S.askOnly, 'P');
  assert.equal(S.gshut, null);
  assert.deepEqual(S.gclosed, {});
  assert.equal(env.hist.pushed.length, 0, 'a pick replaces the entry, so Back leaves the graph');
  flyNeeds();
  assert.equal(S.r.ticket, 'P', 'only one asks: it comes round to the same card');
  const none = await graph('#/graph', { 'GET questions?state=open&limit=1000': [], 'GET tickets?limit=500&offset=0': [T('A', null, 'running'), T('A-1', 'A', 'ready')] });
  flyNeeds();
  assert.equal(none.hist.replaced.length, 0, 'nothing asks: nothing moves');
});

test('a card\'s question badge opens the box with no pane over it, also on the card that is already picked', async () => {
  await graph('#/graph/~/P');
  S.gshut = 'P'; S.gclosed = { 'P-1#1': true };
  const drew = () => drawWaiting();
  onCardOpen({ id: 'P', ask: true });
  assert.equal(S.askOnly, 'P');
  assert.equal(S.gshut, null); assert.deepEqual(S.gclosed, {});
  assert.ok(drew(), 'the same card: no address change brings the box back, so it is drawn');
  onCardOpen({ id: 'Q', ask: false });
  assert.equal(S.askOnly, null);
});

test('the question box is on the graph when the picked card asks; Esc-closed and answered boxes are not', async () => {
  await graph('#/graph/~/P');
  assert.equal(!!viewModel().overlay, true);
  const o = viewModel().overlay;
  assert.equal(o.id, 'P-1'); assert.deepEqual(o.pos, { n: 1, of: 1 });
  S.gshut = 'P'; assert.equal(!!viewModel().overlay, false);
  S.gshut = null; S.gclosed = { 'P-1#1': true }; assert.equal(!!viewModel().overlay, false);
  S.gclosed = {}; S.r = { ...S.r, view: 'needs' }; assert.equal(!!viewModel().overlay, false);
});

test('what keeps an open question box as it is: the question, the picks, the note and the send state; nothing else', async () => {
  await graph('#/graph/~/P');
  const a = askState('P-1');
  assert.equal(askState('P-1'), a);
  S.stats = { slots: { used: 3, total: 4 } }; S.lastOk = 5; S.live = 'polling';
  assert.equal(askState('P-1'), a, 'a count or a clock does not');
  S.pick['P-1'] = 'A'; const b = askState('P-1'); assert.notEqual(b, a);
  S.noteOpen['P-1'] = true; assert.notEqual(askState('P-1'), b);
  S.sent = { id: 'P-1', err: true, msg: 'x' }; const c = askState('P-1'); assert.notEqual(c, b);
  S.sent = { id: 'OTHER', err: true }; assert.equal(askState('P-1'), askState('P-1'));
  S.detail['P-1'] = { id: 'P-1', entries: [Qe(1), { kind: 'answer', round: 1 }, Qe(2)] };
  assert.match(askState('P-1'), /"P-1",2/, 'a follow-up round is a new question');
  assert.equal(askState(null), null);
});

test('a pick on the graph clears the closed boxes and replaces the entry; a start node picks nothing', async () => {
  const env = await graph('#/graph/~/Q');
  S.askOnly = 'Q'; S.gshut = 'Q'; S.gclosed = { x: true };
  pickNode({ kind: 'outcome', key: 'P' });
  assert.equal(S.askOnly, null); assert.equal(S.gshut, null); assert.deepEqual(S.gclosed, {});
  assert.equal(env.loc.hash, '#/graph/~/P');
  pickNode({ kind: 'start' });
  assert.equal(env.loc.hash, '#/graph');
  assert.equal(env.hist.pushed.length, 0);
  const plan = await graph('#/outcomes/P/plan');
  planPick({ kind: 'ticket', key: 'P-2' });
  assert.equal(plan.loc.hash, '#/outcomes/P/plan/P-2');
  planOpen({ kind: 'start' });
  assert.equal(S.tmodal, false);
  planOpen({ kind: 'ticket', key: 'P-2' });
  assert.equal(S.tmodal, true);
});

test('a double click: an outcome card stays on its graph (no ticket graph), a ticket opens in full, a portal enters its workstream', async () => {
  const env = await graph('#/graph/~/P');
  openNode({ kind: 'outcome', id: 'o:P', key: 'P' });
  assert.equal(env.loc.hash, '#/graph/~/P', 'the card stays picked on the work stream graph');
  assert.equal(S.r.id, null, 'no outcome graph opens');
  openNode({ kind: 'ticket', key: 'P-2', outcome: 'P' });
  assert.equal(S.tmodal, true);
  assert.equal(S.r.ticket, 'P-2');
  openNode({ kind: 'ticket', key: 'LOOSE' });
  assert.equal(S.r.ticket, 'P-2', 'a ticket with no outcome does not open');
  openNode({ kind: 'portal', ws: 'web', items: [{ key: 'P' }] });
  assert.equal(env.loc.hash, '#/graph/@web/~/P');
  openNode(null);
});

test('Find lists what matches and Enter takes you to the first without opening its pane; Esc-less typing only narrows', async () => {
  const env = await graph('#/graph');
  S.gfind = 'q';
  assert.equal(viewModel().hits[0].key, 'Q');
  const inputs = []; const doc = { addEventListener: (t, fn) => inputs.push([t, fn]) };
  dispatcher.install(doc);
  const input = inputs.find(i => i[0] === 'input')[1], key = inputs.find(i => i[0] === 'keydown' && true)[1];
  input({ target: { id: 'g-find', value: 'P', closest: () => null } });
  assert.equal(S.gfind, 'P');
  const e = { target: { id: 'g-find', closest: () => null }, key: 'Enter', preventDefault() { this.prevented = true; } };
  key(e);
  assert.equal(S.gfind, null);
  assert.equal(env.loc.hash, '#/graph', 'no pane opens');
  assert.equal(S.findMark, 'P', 'the ring marks it');
  assert.ok(viewModel().graph.nodes.length);
});

test('Copy on a question\'s command writes the code text to the clipboard', async () => {
  await graph('#/graph/~/P');
  const written = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: t => { written.push(t); return Promise.resolve(); } } } });
  const btn = { dataset: { act: 'gcopy' }, tagName: 'BUTTON', textContent: 'Copy', closest: s => (s === '.qcmd' ? { querySelector: q => (q === 'code' ? { textContent: 'npm test' } : null) } : null) };
  dispatcher.dispatch('click', { target: { closest: s => (s === '[data-act]' ? btn : null) }, preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(written, ['npm test']); assert.equal(S.copied, 'npm test', 'the state says what was copied');
  assert.equal(btn.textContent, 'Copy', 'the controller writes no DOM');
  const { qCommand } = await import('../web/views/question.js');
  assert.match(qCommand({ body: { command: 'npm test' } }, '', S.copied), /data-act="gcopy">Copied</, 'the view says Copied');
  assert.match(qCommand({ body: { command: 'npm test' } }, '', null), /data-act="gcopy">Copy</);
  delete globalThis.navigator;
});

test('a question opens in its box beside the card; no pane or page covers the graph', async () => {
  const env = await graph('#/graph/~/P');
  for (const act of ['gq:P-1']) {
    S.gq = null; S.askOnly = null; S.gshut = null;
    click(act);
    assert.equal(S.gq, 'P-1');
    assert.equal(S.gshut, null, `${act} leaves the box open`);
    assert.equal(S.gtab === 'needs', false, `${act} opens no Needs pane`);
  }
  S.gtab = 'needs'; S.askOnly = 'P';
  assert.equal(graphSideHtml(), '', 'a pane that asks draws nothing over the graph');
  env.loc.hash = '#/needs/P-1'; applyRoute();
  assert.equal(env.loc.hash, '#/graph/~/P', 'the old Needs address lands on the graph');
  assert.equal(S.gq, 'P-1'); assert.equal(S.askOnly, 'P');
});
