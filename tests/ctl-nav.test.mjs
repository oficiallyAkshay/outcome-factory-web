// Navigation and the keyboard, through the controllers: the address becomes S.r with every redirect settled first; the keys decide from state.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { S, onDraw, drawWaiting } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { applyRoute, openTicketRow, goBack } from '../web/ctl/nav.js';
import { load } from '../web/ctl/load.js';
import { handleKey } from '../web/ctl/keys.js';
import { installWindow } from '../web/ctl/native.js';
import { railOrder, ticketRows } from '../web/core/model.js';
import { KEYS, getJson } from '../web/core/persist.js';
import { makeEnv, keepOutcomesPage, engineRoutes, T, Qe } from './fe-env.mjs';

keepOutcomesPage(); // these cover the Outcomes page itself, which only the tour still shows

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(25));
const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: () => null, length: 0 }; };

const tickets = [T('P', null, 'running'), T('P-1', 'P', 'waiting', { updated: 1 }), T('P-2', 'P', 'ready'), T('P-3', 'P', 'done'), T('Q', null, 'running'), T('Q-1', 'Q', 'ready'), T('R', null, 'done'), T('R-1', 'R', 'done')];
const details = { 'P-1': { id: 'P-1', entries: [Qe(1)] } };
const questions = [{ ticket: 'P-1', round: 1, at: 1, text: 'Which?', choices: [{ label: 'Yes' }, { label: 'No' }] }];
async function page(hash, extra = {}) {
  await wait(30);
  globalThis.localStorage = store(); globalThis.sessionStorage = store();
  const env = makeEnv(engineRoutes({ tickets, details, questions, extra }));
  env.loc.hash = hash; applyRoute(); await load();
  return env;
}
const target = (extra = {}) => ({ id: '', closest: () => null, matches: () => false, ...extra });
const key = (k, extra = {}) => { const e = { key: k, target: target(extra.target), metaKey: false, ctrlKey: false, altKey: false, prevented: false, preventDefault() { this.prevented = true; }, ...extra }; handleKey(e); return e; };
const rowClick = (attrs, extra = {}) => { const row = { dataset: attrs }; const e = { target: { closest: sel => (sel === '[data-ticket]' && attrs.ticket ? { dataset: { ticket: attrs.ticket } } : sel === '[data-run-ticket]' && attrs.runTicket ? { dataset: { runTicket: attrs.runTicket } } : null) }, preventDefault() { this.prevented = true; }, ...extra }; void row; return dispatcher.dispatch('click', e); };

test('the address becomes the route with every redirect settled before anything draws; a draw is only asked for, never run', async () => {
  const env = await page('#/outcomes');
  const drawn = []; onDraw(w => drawn.push(w));
  env.loc.hash = '#/outcomes'; applyRoute();
  assert.equal(env.loc.hash, '#/outcomes/P', 'the first outcome not yet reached');
  assert.equal(S.r.id, 'P');
  assert.deepEqual(drawn, [], 'nothing drew inside the route change');
  assert.equal(drawWaiting(), 'all');
  env.loc.hash = '#/ticket/Q-1'; applyRoute();
  assert.equal(env.loc.hash, '#/outcomes/Q/tickets/Q-1');
  assert.deepEqual([S.r.view, S.r.id, S.r.tab, S.r.ticket], ['outcomes', 'Q', 'tickets', 'Q-1']);
  env.loc.hash = '#/needs'; applyRoute();
  assert.equal(env.loc.hash, '#/graph/~/P', 'the oldest question opens in its box on the graph, never a page over it');
  assert.equal(S.gq, 'P-1'); assert.equal(S.askOnly, 'P');
  env.loc.hash = '#/ticket/LOOSE'; applyRoute();
  assert.equal(S.r.view, 'ticket');
  assert.equal(env.hist.pushed.length, 0, 'a redirect swaps the entry; Back does not return to the address that redirected');
});

test('a ticket page that gains an outcome with the next read opens on the outcome', async () => {
  const env = await page('#/ticket/LATE-1');
  assert.equal(S.r.view, 'ticket');
  env.routes['GET tickets?limit=500&offset=0'] = [...tickets, T('LATE', null, 'running'), T('LATE-1', 'LATE', 'ready')];
  await load();
  assert.equal(env.loc.hash, '#/outcomes/LATE/tickets/LATE-1');
  assert.equal(S.r.view, 'outcomes');
});

test('opening a ticket remembers where it came from; closing it clears that and the wide view; "since you looked" is read once per outcome', async () => {
  const env = await page('#/graph');
  env.loc.hash = '#/graph/~/P-2'; applyRoute();
  assert.equal(S.origin, '#/graph');
  S.tmodal = true;
  env.loc.hash = '#/graph'; applyRoute();
  assert.equal(S.origin, null); assert.equal(S.tmodal, false);
  const t0 = JSON.parse(JSON.stringify(S.seen));
  env.loc.hash = '#/outcomes/P'; applyRoute();
  assert.ok('P' in S.seen);
  const seenBefore = S.seen.P;
  env.loc.hash = '#/outcomes/Q'; applyRoute(); env.loc.hash = '#/outcomes/P'; applyRoute();
  assert.equal(S.seen.P, seenBefore, 'read once per page load');
  void t0;
  env.loc.hash = '#/outcomes/P/tickets'; applyRoute();
  S.tfilter = 'done'; env.loc.hash = '#/outcomes/Q'; applyRoute();
  assert.equal(S.tfilter, 'all', 'a new outcome starts on all its tickets');
});

test('each top tab remembers its page, and the app\'s tab buttons go back to it', async () => {
  globalThis.addEventListener = () => {};
  const env = await page('#/graph/@web/~/P');
  assert.equal(S.tabRoutes.graph, '#/graph/@web/~/P');
  assert.deepEqual(getJson(KEYS.tabRoutes, null, globalThis.localStorage), S.tabRoutes);
  env.loc.hash = '#/learning'; applyRoute();
  installWindow();
  globalThis.of.view('graph');
  assert.equal(env.loc.hash, '#/graph/@web/~/P');
  assert.equal(S.r.view, 'graph');
  globalThis.of.view('setup');
  assert.equal(S.r.view, 'setup');
  globalThis.of.view('nonsense');
  assert.equal(S.r.view, 'outcomes');
});

test('a link to a ticket opens it where it belongs: on its outcome, in this outcome, or on a page of its own', async () => {
  const env = await page('#/outcomes/P/tickets');
  assert.equal(rowClick({ ticket: 'P-2' }), true);
  assert.equal(env.loc.hash, '#/outcomes/P/tickets/P-2');
  rowClick({ ticket: 'Q-1' });
  assert.equal(env.loc.hash, '#/outcomes/Q/tickets/Q-1', 'a ticket of another outcome opens on that outcome');
  env.loc.hash = '#/setup'; applyRoute();
  rowClick({ ticket: 'P-3' });
  assert.equal(env.loc.hash, '#/outcomes/P/tickets/P-3', 'the pages with no ticket of their own open it on its outcome');
  env.loc.hash = '#/learning'; applyRoute();
  rowClick({ ticket: 'LOOSE-9' });
  assert.equal(env.loc.hash, '#/ticket/LOOSE-9', 'a ticket with no outcome keeps a page of its own');
  env.loc.hash = '#/graph/~/P'; applyRoute();
  openTicketRow('P-2');
  assert.equal(env.loc.hash, '#/graph/~/P-2', 'on the graph the ticket opens beside it');
  rowClick({ runTicket: 'Q-1' });
  assert.equal(env.loc.hash, '#/outcomes/Q/tickets/Q-1');
});

test('on New outcome an action nothing handles does nothing, and a click on a row there still opens nothing', async () => {
  const env = await page('#/new');
  const e = { target: { closest: sel => (sel === '[data-act]' ? { dataset: { act: 'zzz' } } : sel === '[data-ticket]' ? { dataset: { ticket: 'P-2' } } : null) }, preventDefault() {} };
  assert.equal(dispatcher.dispatch('click', e), true);
  assert.equal(env.loc.hash, '#/new');
});

test('Back goes back, or to the graph when there is nowhere to go', async () => {
  const env = await page('#/ticket/LOOSE');
  env.hist.length = 1; goBack();
  assert.equal(env.loc.hash, '#/graph');
  env.hist.length = 3; goBack();
  assert.equal(env.hist.wentBack, true);
});

test('with a question box open on the graph no shortcut fires, but Esc closes the box', async () => {
  const env = await page('#/graph/~/P');
  for (const k of ['c', 'g', 'l', 'r', 'q', '1', '?', 'a', 'e']) { const before = env.loc.hash; key(k); assert.equal(env.loc.hash, before, k); assert.equal(S.help, false, k); }
  assert.equal(S.tmodal, false);
  key('Escape');
  assert.equal(S.gshut, 'P', 'the box is closed for this card');
  key('c');
  assert.equal(S.r.view, 'new', 'with the box closed the shortcuts act again');
});

test('a key typed inside the box\'s own markup is left alone even with the box shut; Ctrl and Cmd shortcuts are not blocked', async () => {
  const env = await page('#/graph/~/P');
  S.gshut = 'P';
  key('c', { target: target({ closest: sel => (sel === '.qnode' ? {} : null) }) });
  assert.equal(S.r.view, 'graph');
  const submitted = [];
  key('Enter', { metaKey: true, target: target({ form: { dataset: { act: 'note' }, requestSubmit: () => submitted.push(1) } }) });
  assert.equal(submitted.length, 1);
});

test('shortcuts go to the tabs and lists; typing in a field takes no shortcut', async () => {
  const env = await page('#/outcomes/P');
  key('2'); assert.equal(env.loc.hash, '#/graph');
  key('3'); assert.equal(env.loc.hash, '#/learning');
  key('q'); assert.equal(env.loc.hash, '#/graph/~/P'); assert.equal(S.gq, 'P-1');
  env.loc.hash = '#/learning'; applyRoute();
  key('c'); assert.equal(S.r.view, 'new');
  const typing = { closest: sel => (/input/.test(sel) ? {} : null) };
  key('l', { target: target(typing) });
  assert.equal(S.r.view, 'new', 'typing in a field is not a shortcut');
  key('Escape', { target: target({ ...typing, blur() { this.blurred = true; } }) });
});

test('j and k step through the lists in the model\'s order: Needs, the Tickets tab under its filter, the outcome rail', async () => {
  const env = await page('#/outcomes/P/tickets');
  S.tfilter = 'all';
  assert.deepEqual(ticketRows(S.outs.find(o => o.id === 'P')), ['P-1', 'P-2', 'P-3']);
  S.tfilter = 'done';
  assert.deepEqual(ticketRows(S.outs.find(o => o.id === 'P')), ['P-3']);
  S.tfilter = 'all';
  key('j'); assert.equal(env.loc.hash, '#/outcomes/P/tickets/P-1', 'nothing picked: the first');
  key('j'); assert.equal(env.loc.hash, '#/outcomes/P/tickets/P-2');
  key('ArrowUp'); assert.equal(env.loc.hash, '#/outcomes/P/tickets/P-1');
  const rail = await page('#/outcomes/P');
  assert.deepEqual(railOrder(S.outs), ['P', 'Q', 'R'].filter(id => railOrder(S.outs).includes(id)));
  assert.ok(!railOrder(S.outs).includes('R'), 'reached outcomes fold behind a count');
  assert.ok(railOrder(S.outs, { showDone: true }).includes('R'));
  assert.deepEqual(railOrder(S.outs, { q: 'q-1' }), ['Q'], 'a search matches the outcome\'s tickets');
  key('j'); assert.equal(rail.loc.hash, '#/outcomes/Q');
  key('k'); assert.equal(rail.loc.hash, '#/outcomes/P');
  key('ArrowDown'); assert.equal(rail.loc.hash, '#/outcomes/P', 'the arrows scroll a page where no list owns them');
  const needs = await page('#/needs/P-1');
  key('j'); assert.equal(needs.loc.hash, '#/needs/P-1', 'one question: nowhere to step');
});

test('on the Needs page a number picks that option; Esc leaves a ticket for where it was opened from', async () => {
  const env = await page('#/needs/P-1');
  key('2');
  assert.equal(S.pick['P-1'], 'B');
  key('1'); assert.equal(S.pick['P-1'], 'A');
  const o = await page('#/graph/~/P');
  S.railFollow = false;
  o.loc.hash = '#/outcomes/P/tickets/P-2'; applyRoute();
  S.origin = '#/graph/~/P';
  key('Escape');
  assert.equal(o.loc.hash, '#/graph/~/P');
  key('Escape');
  assert.equal(S.gshut, 'P', 'the card asks: its box closes first');
  key('Escape');
  assert.equal(S.r.ticket, null);
  void env;
});

test('Esc closes the topmost thing first: the keys help, the wide ticket, Find, the rail search', async () => {
  const env = await page('#/graph');
  S.help = true; S.tmodal = true; S.gfind = 'x'; S.railQ = 'q';
  S.r = { ...S.r, ticket: 'P-2' };
  const { toggleHelp } = await import('../web/ctl/chrome.js');
  globalThis.document = { getElementById: id => ({ hidden: false, setAttribute() {}, querySelector: () => ({ focus() {} }), set innerHTML(v) {} }) };
  key('Escape'); assert.equal(S.help, false);
  key('Escape'); assert.equal(S.tmodal, false);
  key('Escape'); assert.equal(S.gfind, null);
  delete globalThis.document; void toggleHelp; void env;
});

test('Cmd+Enter submits only an answer form that is showing', async () => {
  const env = await page('#/needs/P-1');
  globalThis.document = { querySelectorAll: () => [] };
  const before = env.sent('POST').length;
  key('Enter', { metaKey: true });
  assert.equal(env.sent('POST').length, before, 'no form, no POST');
  const form = { dataset: { act: 'answer', id: 'P-1' }, querySelector: sel => (sel === '[name="text"]' ? { value: 'do it my way' } : null) };
  globalThis.document = { querySelectorAll: () => [form] };
  const e = key('Enter', { metaKey: true });
  await wait(10);
  assert.equal(env.sent('POST', /tickets\/P-1\/answer$/).length, 1); assert.ok(e.prevented);
  delete globalThis.document;
});

test('an old address of the ticket graph inside an outcome lands on the work stream graph with that outcome picked', async () => {
  const env = await page('#/graph');
  for (const [from, to] of [['#/graph/P', '#/graph/~/P'], ['#/graph/P/P-2', '#/graph/~/P-2'], ['#/graph/@web/P', '#/graph/@web/~/P']]) {
    env.loc.hash = from; applyRoute();
    assert.equal(env.loc.hash, to, `${from} is rewritten`);
    assert.equal(S.r.view, 'graph'); assert.equal(S.r.id, null, 'no outcome graph opens');
    assert.equal(S.r.ticket, to.split('/').pop());
  }
});
