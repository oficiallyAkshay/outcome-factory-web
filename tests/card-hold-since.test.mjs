// The panel reads "held since" once: when it has been good since, and when it is met if it stays good, come from that one time, and a
// counted miss after the engine's "held since" makes both out of date.
process.env.TZ = 'America/New_York'; // before any Date is made: the reader's own zone, here the engine's too
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stepPanelHtml } from '../web/card/step-panel.js';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from './helpers/ctx.mjs';
import { chart, notes } from './helpers/panel.mjs';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8'));
const d = n => Date.UTC(2026, 11, n, 14, 0), W = LIVE.waiting;
const v = (n, value) => ({ kind: 'value', value, made: d(n), counts: true });
function card(checkIns, reason) {
  const tp = { ...W, checkIns, reason }, rec = { line: 1, text: 'A line', state: 'open', proof: tp.proof, locked: false, waitsFor: 0, nextCheck: d(20), typedProof: tp, parents: [] };
  const ts = [{ id: 'P', parent: null, stage: 'ready', title: 'P', updated: 1, body: 'Done when\n- A line\n', lines: [rec] }, { id: 'T-1', parent: 'P', stage: 'done', title: 't', updated: 1, line: 1 }];
  const by = Object.fromEntries(outcomes(ts).map(o => [o.id, o]));
  return stepPanelHtml(cardModel(by.P, by).lines[0], { tab: 'proof' });
}
test('good since and the day it is met if it stays good come from the one time', () => {
  const h = card([v(14, 1.5), v(15, 1.6), v(17, 1.4), v(18, 1.7), v(19, 1.6)], 'held since 2026-12-14 14:00, 7 days');
  assert.ok(notes(h).includes('Good since Dec 14, 9:00 AM'), notes(h).join('|'));
  assert.ok(notes(h).includes('Met if it stays good • Dec 21, 9:00 AM'));
});
test('a counted miss after "held since" makes it out of date: neither shows', () => {
  const h = card([v(14, 1.5), v(15, 2.6), v(17, 1.4), v(18, 1.7), v(19, 1.6)], 'held since 2026-12-14 14:00, 7 days');
  assert.doesNotMatch(h, /Good since|stays good/);
});
test("the engine's own zone reads the same: good since, the day it is met, and out of date", () => {
  const h = card([v(14, 1.5), v(15, 1.6), v(17, 1.4), v(18, 1.7), v(19, 1.6)], 'held since 9:00 AM on 14 Dec, until 9:00 AM on 21 Dec');
  assert.ok(notes(h).includes('Good since Dec 14, 9:00 AM'), notes(h).join('|'));
  assert.ok(notes(h).includes('Met if it stays good • Dec 21, 9:00 AM'));
  assert.doesNotMatch(card([v(14, 1.5), v(15, 2.6), v(19, 1.6)], 'held since 9:00 AM on 14 Dec, until 9:00 AM on 21 Dec'), /Good since|stays good/);
});
test('a count held since before the oldest reading shown marks the chart as cut, in both forms', () => {
  for (const since of ['2026-12-10 14:00', '2026-12-10 14:00 UTC', '9:00 AM on 10 Dec'])
    assert.equal(chart(card([v(14, 1.5), v(15, 1.6), v(19, 1.6)], `held since ${since}, until ${since}`))?.cutSince, Date.UTC(2026, 11, 10, 14), since);
});
