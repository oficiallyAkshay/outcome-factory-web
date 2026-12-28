// A waiting ticket with no open question says the engine's own reason (explain of its ticket read) on every surface, and only a
// wait on a merge or a check takes the merge look and its words. A wait after a failure takes the failed look.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitWaits } from '../web/model/questions.js';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { cellOf, noCtx } from '../web/model/cells.js';
import { cardHtml } from '../web/card/view.js';
import { ticketsHtml } from '../web/views/outcome.js';
import { railHtml } from '../web/views/rail.js';
import { graphData } from '../web/model/graph-data.js';
import { graphCardHtml } from '../web/graph/render.js';
import { ticketCell } from '../web/views/plan.js';

// Live shape: the field names of a ticket read and the engine's explain forms (tests/fixtures/held-why-live.json).
const LIVE = JSON.parse(readFileSync(new URL('./fixtures/held-why-live.json', import.meta.url), 'utf8'));
const shaped = () => Object.fromEntries(LIVE.keys.map(k => [k, null]));
const T = (id, parent, stage, extra = {}) => ({ ...shaped(), id, parent, stage, title: id, body: '', updated: 1, lane: 'main', blockers: [], labels: [], roles: [], lines: [], filed: [], ...extra });

// P has two tickets that wait with no open question: W-1 after a failure, W-2 for its pull request to merge.
function board(explain1, explain2 = LIVE.forms.merge) {
  const raw = [T('P', null, 'ready', { body: 'Done when\n- one\n' }), T('W-1', 'P', 'waiting', { line: 1, explain: explain1 }), T('W-2', 'P', 'waiting', { line: 1, explain: explain2 })];
  const ctx = { ...noCtx(), asking: new Set() };
  const outs = outcomes(splitWaits(raw, {}, ctx.asking));
  const by = Object.fromEntries(outs.map(o => [o.id, o]));
  const card = cardModel(by.P, by, { ctx });
  const html = cardHtml(card);
  const tip = id => html.match(new RegExp(`data-tk="${id}"[^>]*>.*?<span class="oc-tip">(.*?)</span></a>`))?.[1] ?? '';
  const row = id => ticketsHtml(by.P, { now: 2, ctx }).match(new RegExp(`<tr class="row" data-ticket="${id}".*?</tr>`))?.[0] ?? '';
  const node = id => graphData(outs, { filter: 'all', focus: 'P', ctx }).nodes.find(n => n.key === id);
  return { by, card, tip, row, node, rail: railHtml(outs, 'P', { byOut: by }), ctx };
}
const plain = s => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the live read carries explain on each ticket, and the engine forms the app reads', () => {
  assert.ok(LIVE.keys.includes('explain'));
  for (const w of LIVE.waiting) assert.equal(typeof w.explain, 'string');
});

test('a ticket that waits after a failure: its hover and its row say the reason, the failed look, and no merge', () => {
  const b = board(LIVE.forms.failure);
  const cell = b.card.lines[0].cells.find(c => c.id === 'W-1');
  assert.equal(cell.c, 'x', 'the failed look, not the merge look');
  const tip = plain(b.tip('W-1')), row = plain(b.row('W-1'));
  assert.match(tip, /Waits after a failure: linear: Argument Validation Error/);
  assert.match(row, /Waits after a failure: linear: Argument Validation Error/);
  for (const s of [tip, row]) assert.doesNotMatch(s, /merge/i);
  assert.match(b.row('W-1'), /class="c x"/);
});

test('a ticket that waits for its pull request to merge keeps the merge look and names the pull request', () => {
  for (const form of [LIVE.forms.merge, LIVE.forms.checks]) {
    const b = board(LIVE.forms.failure, form);
    const cell = b.card.lines[0].cells.find(c => c.id === 'W-2');
    assert.equal(cell.c, 'g');
    const tip = plain(b.tip('W-2'));
    assert.match(tip, /Waits on a merge or a check/);
    assert.match(tip, /pull request 412/);
    assert.match(plain(b.row('W-2')), /pull request 412/);
  }
});

test('a fault the engine waits out is the waiting look; any other wait is Waiting, never the merge words', () => {
  assert.equal(board(LIVE.forms.transient).card.lines[0].cells.find(c => c.id === 'W-1').c, 'p');
  assert.equal(board(LIVE.forms.retry).card.lines[0].cells.find(c => c.id === 'W-1').c, 'p');
  const b = board(LIVE.forms.release);
  const tip = plain(b.tip('W-1'));
  assert.match(tip, /Waiting/);
  assert.match(tip, /Waits for tool 1\.2\.3 on mac-a/);
  assert.doesNotMatch(tip, /merge/i);
});

test('card, rail, graph and plan show the same look and the same words for the same ticket', () => {
  for (const form of [LIVE.forms.failure, LIVE.forms.merge, LIVE.forms.transient, LIVE.forms.release]) {
    const b = board(form), t = b.by.P.kids.find(k => k.id === 'W-1'), want = cellOf(t);
    const words = form[0].toUpperCase() + form.slice(1);
    // card
    assert.equal(b.card.lines[0].cells.find(c => c.id === 'W-1').c, want, form);
    assert.ok(plain(b.tip('W-1')).includes(words), `card: ${form}`);
    // rail: the outcome's marks hold the same letter
    assert.match(b.rail, new RegExp(`class="c ${want}"[^>]*data-t="W-1"`), `rail: ${form}`);
    // graph, and the plan tab, which draws the same graph cards
    const n = b.node('W-1'), card = graphCardHtml(n);
    assert.match(card, new RegExp(`class="c ${want}"`), `graph: ${form}`);
    assert.ok(plain(card).includes(words), `graph: ${form}`);
    assert.match(ticketCell(t), new RegExp(`class="c ${want}"`), `plan: ${form}`);
    // ticket row
    assert.ok(plain(b.row('W-1')).includes(words), `row: ${form}`);
  }
});

test('a merged pull request that the engine has still to finish is no merge wait: the still waiting look', () => {
  const words = 'pull request merged, waiting for the engine to finish it';
  const b = board(words);
  assert.equal(b.card.lines[0].cells.find(c => c.id === 'W-1').c, 'p');
  assert.match(plain(b.tip('W-1')), /Waiting .*Pull request merged, waiting for the engine to finish it/i);
});
