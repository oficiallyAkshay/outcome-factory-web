// The hover of a ticket that waits on its own pull request names it (PR: repository#number, a link) and says what each check does. A ticket
// that waits on another ticket names that ticket, and that ticket's pull request. The outcome's card has no line for a wait: the graph draws it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { noCtx } from '../web/model/cells.js';
import { prFacts } from '../web/model/ci.js';
import { cardHtml } from '../web/card/view.js';
import { tipLinks } from '../web/card/hover.js';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, parent, stage, extra = {}) => ticketRow(id, parent, stage, { lane: 'main', blockers: [], ...extra });
const ck = (name, status, conclusion = null) => ({ name, status, conclusion });
const ci = (checks, extra = {}) => ({ pr: 9, url: 'https://github.com/example/tool/pull/9', state: 'open', merge: 'BLOCKED', checks, ...extra });
const ts = [T('P', null, 'ready', { body: 'Done when\n- one\n' }), T('A', 'P', 'held', { line: 1, title: 'Publish it', why: 'waits for checks on pull request 9' }),
  T('B', 'P', 'ready', { line: 1, title: 'Count it', blockers: ['A'], blockedBy: ['A'] })];
const tip = (id, read) => {
  const by = Object.fromEntries(outcomes(ts, { runs: [] }).map(o => [o.id, o]));
  return cardHtml(cardModel(by.P, by, { ctx: { ...noCtx(), ci: { A: read } } })).match(new RegExp(`data-tk="${id}"[^>]*>.*?(<span class="oc-tip">.*?)</a>`))[1];
};

test('its own pull request: the name is a link, open checks have a line each, passed ones are counted', () => {
  const h = tipLinks(tip('A', ci([ck('lint', 'completed', 'success'), ck('replay', 'in_progress'), ck('mac', 'completed', 'success')])));
  assert.match(h, /Waits for checks<\/b>/);
  assert.match(h, /PR: <a class="tip-go" href="https:\/\/github\.com\/example\/tool\/pull\/9" target="_blank" rel="noopener">tool#9<\/a>/);
  assert.match(h, /<span>replay<\/span><em>Running<\/em>/);
  assert.match(h, /<span>2 checks<\/span><em>Passed<\/em>/);
  assert.doesNotMatch(h, /on pull request 9/, 'the number is said once');
});

test('a failed check comes first, a merge conflict is named, and passed checks wait to merge', () => {
  const h = tip('A', ci([ck('a', 'in_progress'), ck('b', 'completed', 'failure')]));
  assert.match(h, /A check failed/);
  assert.ok(h.indexOf('<span>b</span>') < h.indexOf('<span>a</span>'));
  assert.match(tip('A', ci([], { merge: 'DIRTY' })), /Merge conflict/);
  assert.match(tip('A', ci([ck('a', 'completed', 'success')])), /Waits to merge/);
});

test('a ticket with a pull request that waits for another reason keeps that reason, and its pull request under it', () => {
  const was = ts[1].why; ts[1].why = 'waits for a free slot to go on';
  const h = tip('A', ci([ck('a', 'in_progress')])); ts[1].why = was;
  assert.match(h, /Waits for a free slot to go on<\/span><span class="prb">/);
  assert.doesNotMatch(h, /Waits for checks/);
});

test('a wait on another ticket links that ticket and names its pull request', () => {
  const h = tipLinks(tip('B', ci([ck('a', 'in_progress')])));
  assert.match(h, /Blocked by <a class="tip-go" href="[^"]*" data-oc-go data-tk="A">A<\/a>: Publish it/);
  assert.match(h, /PR: <a [^>]*>tool#9<\/a><i> · Waits for checks<\/i>/);
});

test('a merged, closed, stale or missing pull request gives no facts; a bad address is no link', () => {
  for (const x of [ci([], { state: 'merged' }), ci([], { state: 'closed' }), ci([], { stale: true }), { pr: null }, null]) assert.equal(prFacts(x), null);
  assert.doesNotMatch(tip('A', ci([], { url: 'javascript:alert(1)' })), /data-href="javascript/);
});

test('the card of an outcome has no line for a ticket of another outcome it waits on', () => {
  const two = [...ts, T('Q', null, 'ready', { body: 'Done when\n- two\n' }), T('Q-1', 'Q', 'ready', { line: 1, blockers: ['A'] })];
  const by = Object.fromEntries(outcomes(two, { runs: [] }).map(o => [o.id, o]));
  assert.doesNotMatch(cardHtml(cardModel(by.Q, by, { ctx: noCtx() })), /oc-out|Waits on <a/);
});
