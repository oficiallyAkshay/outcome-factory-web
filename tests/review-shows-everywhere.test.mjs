import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { livePlaces } from '../web/model/home-data.js';

// An outcome whose tickets are all done and whose own review runs: no ticket cell is running, so only the runs show it.
const ts = [{ id: 'R', title: 'Review me', stage: 'running', body: '', updated: 1, lane: 'main' }, { id: 'R-1', parent: 'R', title: 'Part', stage: 'done', updated: 1 }];
const runs = [{ id: 'R#1', ticket: 'R', state: 'running', started: 1 }];

test('an outcome\'s own running review shows on the card, the outcome row, Home\'s slots and the Railway slot minutes', () => {
  const o = outcomes(ts, { now: 6e4 * 5, runs })[0];
  assert.equal(o.live.length, 1, 'the outcome row holds the live review');
  const card = cardModel(o, { R: o });
  assert.equal(card.reviews.length, 1, 'the card shows the review');
  assert.ok(card.review, 'the card says it is in review');
  const now = 6e4 * 12;
  const places = livePlaces({ cells: { local: [{ ticket: 'R', since: 6e4 * 2 }], burstCells: [{ run: { ticket: 'R', since: 6e4 * 4 } }], limits: { burst: 1 } }, tickets: ts, now });
  assert.equal(places[0].slots[0][2], 'Review me', 'the local slot names the outcome');
  assert.equal(places[0].slots[0][1], 10);
  assert.equal(places.find(p => p.id === 'burst').slots[0][1], 8, 'the Railway slot shows its minutes');
});

test('without the runs the same outcome shows no review (why a failed read must keep the old runs)', () => {
  const o = outcomes(ts, { now: 6e4 * 5, runs: [] })[0];
  assert.equal(o.live.length, 0);
  assert.equal(cardModel(o, { R: o }).reviews.length, 0);
});
