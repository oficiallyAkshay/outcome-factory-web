import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml } from '../web/card/view.js';
import { overviewHtml } from '../web/views/outcome.js';
import { cardModel } from './helpers/ctx.mjs';

// The engine sends why nothing of a line runs (`reason`, src/filing-check.mjs); the card and the outcome page say it in place of
// Review not reached.
const T = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', updated: 1, ...extra });
const body = 'Done when\n- Brand shown\n- Site ships\n- Docs read\n';
const rec = (line, reason) => ({ line, state: 'open', text: body.split('\n')[line].slice(2), reason });
const off = { code: 'stream-off', stream: 'of', text: 'work stream of is off: it starts nothing' };
const shown = lines => {
  const outs = outcomes([T('P', null, 'ready', { body, lines })], { now: 5, runs: [] }), by = Object.fromEntries(outs.map(o => [o.id, o]));
  return { card: cardHtml(cardModel(by.P, by)), page: overviewHtml(by.P, { detail: {}, runs: [], now: 5, seen: 0, byOut: by }) };
};

test('a line with no session ticket reads Not fully filed, and a filed line keeps Review not reached', () => {
  const { card, page } = shown([rec(1, { code: 'not-filed', text: 'no session ticket serves this line' }), rec(2, null), rec(3, null)]);
  assert.equal((card.match(/<span class="oc-none">Not fully filed<\/span>/g) ?? []).length, 1);
  assert.equal((card.match(/>Review not reached</g) ?? []).length, 2);
  assert.match(page, /Gap\.<\/b> Not fully filed</);
});

test('every line of an outcome in a work stream that is off reads that the stream is off', () => {
  const { card, page } = shown([rec(1, off), rec(2, off), rec(3, off)]);
  assert.equal((card.match(/<span class="oc-none">Work stream is off: nothing starts until it is on<\/span>/g) ?? []).length, 3);
  assert.doesNotMatch(card, /Review not reached/);
  assert.equal((page.match(/Gap\.<\/b> Work stream is off: nothing starts until it is on</g) ?? []).length, 3);
});
