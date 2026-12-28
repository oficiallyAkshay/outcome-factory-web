// A ticket the engine says is held for another ticket (`blockedBy`) looks blocked, keeps its place in line behind it and names that ticket, on the
// card, the graph, the run order and Home's plan. It needs no blocker link. Without the field (an older engine) nothing changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { noCtx } from '../web/model/cells.js';
import { runOrder, mergeFresh, whyNot } from '../web/model/tickets.js';
import { splitWaits } from '../web/model/questions.js';
import { graphData } from '../web/model/graph-data.js';
import { graphCardHtml } from '../web/graph/render.js';
import { homePlan } from '../web/model/home-plan.js';
import { cardHtml } from '../web/card/view.js';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, parent, stage, extra = {}) => ticketRow(id, parent, stage, { lane: 'main', blockers: [], ...extra });
const board = (held, stage = 'ready') => [T('P', null, 'ready', { body: 'Done when\n- one\n', order: 0 }),
  T('T-5127', 'P', 'ready', { line: 1, rank: 2, title: 'Store the job mark' }),
  T('T-5130', 'P', stage, { line: 1, rank: 1, title: 'Read the mark', explain: 'held: nothing changed since its last run ended (x)', ...held })];
const HELD = { blockedBy: ['T-5127'] };
const card = ts => {
  const by = Object.fromEntries(outcomes(ts, { runs: [] }).map(o => [o.id, o]));
  return cardModel(by.P, by, { place: runOrder(ts), ctx: noCtx() });
};
const cellOf = (m, id) => m.lines[0].cells.find(c => c.id === id);
const elementOf = (m, id) => cardHtml(m).match(new RegExp(`<a class="([^"]*)"[^>]*data-tk="${id}".*?</a>`));

test('a held ticket has its number, after the ticket it waits for', () => {
  assert.deepEqual(runOrder(board(HELD)), { 'T-5127': 1, 'T-5130': 2 });
  assert.deepEqual(runOrder(board({})), { 'T-5127': 1, 'T-5130': 2 }, 'without the field it is numbered as before');
});

test('its cell is the blocked one, with its number, and its hover names the blocker', () => {
  const [html, cls] = elementOf(card(board(HELD)), 'T-5130');
  assert.match(cls, /\bwait\b/);
  assert.match(html, /data-waits="T-5127"/);
  assert.match(html, /Waits for <b[^>]*>T-5127<\/b><\/span><span class="bt">Store the job mark/);
  assert.match(html, /#2 in line/);
  assert.match(html, /data-oc-go aria-label="[^"]*">2<span class="oc-tip">/, 'its place in line, as every to-do cell');
  // An older engine sends no field: the cell is as it was.
  const [old, oldCls] = elementOf(card(board({})), 'T-5130');
  assert.doesNotMatch(oldCls, /\bwait\b/);
  assert.match(old, /#2 in line/);
  assert.doesNotMatch(old, /Waits for/);
});

test('a waiting run that waits for a ticket is blocked too, and says it once', () => {
  const ts = splitWaits(board({ ...HELD, explain: 'waits for T-5127 to finish' }, 'waiting'), {}, new Set());
  const m = card(ts);
  assert.equal(cellOf(m, 'T-5130').c, 'p');
  const [html, cls] = elementOf(m, 'T-5130');
  assert.match(cls, /\bwait\b/);
  assert.match(html, /Waits for <b[^>]*>T-5127<\/b><\/span><span class="bt">Store the job mark/);
  assert.doesNotMatch(html, /to finish|No job runs it now/);
});

test('a hold that came from the outcome says so', () => {
  const ts = [...board(HELD), T('Q', null, 'ready', { body: 'Done when\n- q\n', blockers: ['T-5127'] }), T('T-5140', 'Q', 'ready', { line: 1, blockedBy: ['T-5127'] })];
  const by = Object.fromEntries(outcomes(ts, { runs: [] }).map(o => [o.id, o]));
  const m = cardModel(by.Q, by, { place: runOrder(ts), ctx: noCtx() });
  assert.match(cardHtml(m), /Its outcome waits for <b[^>]*>T-5127<\/b><\/span><span class="bt">Store the job mark/);
});

test('the graph node is held and names the blocker', () => {
  const ts = board(HELD);
  const g = graphData(outcomes(ts, { now: 5, runs: [] }), { now: 5, focus: 'P', ctx: noCtx() });
  const html = graphCardHtml(g.nodes.find(n => n.id === 'T-5130'));
  assert.match(html, /^<div class="gn ticket[^"]*\bwait\b/);
  assert.match(html, /Blocked by <b[^>]*>T-5127<\/b>: Store the job mark/);
});

test('the fallback reason does not count it as next in line', () => {
  const t = board(HELD)[2];
  assert.match(whyNot({ ...t, job: 'build' }, [], { byId: Object.fromEntries(board(HELD).map(x => [x.id, x])) }).text, /It waits on T-5127/);
});

test('Home\'s plan starts it after its blocker', () => {
  const rows = held => board(held).filter(t => t.parent).map(t => ({ ...t, parent: null, job: 'build' }));
  const run = held => homePlan(rows(held), { lanes: [{ id: 'main', slots: 2 }], total: 2, now: 0 }).streams[0].run.at(-1)[1];
  assert.ok(run(HELD) > run({}), 'one after the other, not side by side');
});

test('a fresh read with no field takes the hold off', () => {
  const [t] = mergeFresh([T('a', 'P', 'ready', HELD)], { a: T('a', 'P', 'ready') });
  assert.equal(t.blockedBy, undefined);
});
