// The proof card says how often a proof is checked, what it needs, since when it is good, and the next check, in the viewer's zone.
// Live shape: tests/fixtures/typed-proof-live.json (typedView of GET /api/tickets/:id). The engine's own answer drives every time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { factsOf, factsHtml } from '../web/card/proof-facts.js';
import { lineCardHtml } from '../web/card/view.js';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8'));
const NOW = Date.UTC(2026, 11, 19, 15, 0); // 10:00 AM Eastern, 3:00 PM UTC
const W = LIVE.waiting, card = (tp, extra = {}) => ({ checkIns: tp.checkIns, edits: tp.edits, reason: tp.reason, next: null, ...extra });
const hours = { count: 2, unit: 'hours' };

test('a repeating proof says every 5 minutes, must hold 2 hours, good since, met at, and the next check, in the viewer zone', () => {
  const sp = { ...W.proof, trigger: { type: 'clock', every: 5, unit: 'minutes' }, window: hours };
  const c = card(W, { reason: 'held since 2026-12-19 14:58', next: { kind: 'clock', at: Date.UTC(2026, 11, 19, 15, 3) } });
  assert.deepEqual(factsOf(sp, c, 'waiting', NOW, 'America/New_York'), ['Checked every 5 minutes', 'Must hold for 2 hours',
    'Good since 9:58 AM, met at 11:58 AM if it stays good', 'Next check at 10:03 AM']);
  assert.match(factsOf(sp, c, 'waiting', NOW, 'Asia/Kolkata').join('|'), /Good since 8:28 PM, met at 10:28 PM.*Next check at 8:33 PM/, 'the viewer\'s own zone, not Eastern');
});

test('a daily proof says once a day at the engine UTC time in the viewer zone; an event proof says when', () => {
  const daily = factsOf({ ...W.proof, window: null, trigger: { type: 'clock', at: '13:00' } }, card(W, { next: { kind: 'daily', at: Date.UTC(2026, 11, 20, 13) } }), 'waiting', NOW, 'America/New_York');
  assert.deepEqual(daily, ['Checked once a day at 8:00 AM', 'Next check at Dec 20, 8:00 AM']);
  const ev = factsOf({ ...W.proof, window: null, trigger: { type: 'event', event: 'pr-merged' } }, card(W, { next: { kind: 'event', event: 'pr-merged' } }), 'waiting', NOW);
  assert.deepEqual(ev, ['Checked when a pull request merges']);
});

test('a met proof shows none of it; a changed proof and a bad reading say the count started again and why', () => {
  assert.deepEqual(factsOf(LIVE.met.proof, card(LIVE.met), 'met', NOW), []);
  const ed = { by: 'owner', at: Date.UTC(2026, 11, 19, 14), changes: [{ field: 'window', from: null, to: hours }] };
  const c = card(W, { checkIns: [], edits: [ed], reason: null });
  assert.match(factsOf({ ...W.proof, window: hours }, c, 'waiting', NOW, 'America/New_York').join('|'), /Count started again at 9:00 AM: the proof was changed/);
  assert.match(factsOf({ ...W.proof, window: hours }, card(W, { edits: [], reason: 'miss' }), 'not met', NOW).join('|'), /Count started again: a reading missed the target/);
  assert.equal(factsHtml({ ...W.proof, trigger: { type: 'event', event: 'run-ended' }, window: null }, card(W), 'waiting', NOW).includes('Checked when a run ends'), true);
});

test('the line card carries the facts and a locked one does not', () => {
  const l = { text: 'x', proof: 'waiting', cells: [], card: { ...card(W), spec: W.proof, needs: [], unlocks: [], what: '' } };
  assert.match(lineCardHtml(l, NOW), /Checked once a day at/);
  assert.doesNotMatch(lineCardHtml({ ...l, proof: 'locked', card: { ...l.card, waitsFor: 2 } }, NOW), /Checked/);
});
