// The card reads "held since" once: the facts and the chart's window end come from the same time, and a counted miss after the engine's
// "held since" makes that time out of date for both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lineCardHtml } from '../web/card/view.js';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from './helpers/ctx.mjs';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8'));
const d = n => Date.UTC(2026, 11, n, 14, 0), NOW = d(19) + 3_600_000, W = LIVE.waiting;
const v = (n, value) => ({ kind: 'value', value, made: d(n), counts: true });
function card(checkIns, reason) {
  const tp = { ...W, checkIns, reason }, rec = { line: 1, text: 'A line', state: 'open', proof: tp.proof, locked: false, waitsFor: 0, nextCheck: d(20), typedProof: tp, parents: [] };
  const ts = [{ id: 'P', parent: null, stage: 'ready', title: 'P', updated: 1, body: 'Done when\n- A line\n', lines: [rec] }, { id: 'T-1', parent: 'P', stage: 'done', title: 't', updated: 1, line: 1 }];
  const by = Object.fromEntries(outcomes(ts).map(o => [o.id, o]));
  return lineCardHtml(cardModel(by.P, by).lines[0], NOW, null, 'prove');
}
const endOf = h => JSON.parse(h.match(/data-pc="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&')).end;
test('the met time in the facts is the end of the chart window', () => {
  const h = card([v(14, 1.5), v(15, 1.6), v(17, 1.4), v(18, 1.7), v(19, 1.6)], 'held since 2026-12-14 14:00, 7 days');
  assert.match(h, /Good since Dec 14, 9:00 AM, met at Dec 21, 9:00 AM/);
  assert.equal(endOf(h), d(21));
});
test('a counted miss after "held since" makes it out of date: no Good since, and the window runs from the readings', () => {
  const h = card([v(14, 1.5), v(15, 2.6), v(17, 1.4), v(18, 1.7), v(19, 1.6)], 'held since 2026-12-14 14:00, 7 days');
  assert.doesNotMatch(h, /Good since/);
  assert.equal(endOf(h), d(17) + 7 * 86_400_000);
});
