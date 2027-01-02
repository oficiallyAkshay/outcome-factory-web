import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';
import { railHtml } from '../web/views/rail.js';
import { railGroups } from '../web/model/lists.js';
import { finished } from '../web/model/report.js';
import { homeData } from '../web/model/home.js';

// An outcome whose tickets are done and whose lines are met, but whose head the engine has not closed: it waits for its final review.
const WORDS = 'All lines met, waiting for final review';
const head = over => ({ id: 'W', title: 'Wait', stage: 'running', body: '', updated: 5e5, lines: [{ text: 'Alpha', state: 'met' }], ...over });
const kid = { id: 'W-1', parent: 'W', title: 'Part', stage: 'done', updated: 1 };
const one = h => outcomes([h, kid], { now: 6e5 })[0];

test('all met with the head not done waits for the final review: not reached', () => {
  const o = one(head());
  assert.equal(o.reached, false);
  assert.equal(o.finalWait, true);
  assert.equal(o.status, WORDS);
});

test('the head done is reached, as before', () => {
  const o = one(head({ stage: 'done' }));
  assert.equal(o.reached, true);
  assert.equal(o.finalWait, false);
});

test('a head with no real ticket, or no line records (an engine that cannot review), still reads reached when all is met', () => {
  assert.equal(outcomes([kid], { now: 6e5 })[0].reached, true); // a stub head (synthetic)
  const old = one(head({ lines: undefined, body: '## Done when\n- [x] Alpha' }));
  assert.equal(old.finalWait, false);
});

test('the card shows the words, no tick, no Reached, and no proof wait', () => {
  const o = one(head()), m = cardModel(o, { W: o });
  assert.equal(m.done, false);
  assert.equal(m.finalWait, true);
  assert.equal(m.proof, false);
  const html = cardHtml(m);
  assert.ok(html.includes('All lines met') && html.includes('Final review')); // the badge says the state, the line under the title the review
  assert.ok(!html.includes('Reached') && !html.includes('class="chk"'));
});

test('the rail keeps it among the open ones with the words', () => {
  const o = one(head()), outs = [o];
  const g = railGroups(outs);
  assert.deepEqual(g.done, []);
  assert.equal([...g.live, ...g.one].length, 1);
  const html = railHtml(outs, null, {});
  assert.ok(html.includes(WORDS));
  assert.ok(!finished(o));
});

test('a closed outcome in the rail and card says Reached with the tick', () => {
  const o = one(head({ stage: 'done' })), m = cardModel(o, { W: o });
  assert.ok(cardHtml(m).includes('Reached') && cardHtml(m).includes('chk'));
  assert.ok(!cardHtml(m).includes(WORDS));
});

test('Home counts it among the open outcomes, and a closed one not', () => {
  assert.equal(homeData([one(head())]).streams[0].open, 1);
  assert.equal(homeData([one(head({ stage: 'done' }))]).streams[0].open, 0);
});

test('the card says when the final review runs, or what holds it', () => {
  const says = over => { const o = one(head({ stage: 'ready', ...over })); return cardHtml(cardModel(o, { W: o })); };
  assert.ok(says({}).includes('Final review is next'));
  assert.ok(says({ explain: 'held: O-2 waits out a fault' }).includes('Final review on hold: O-2 waits out a fault'));
  assert.ok(says({ explain: 'waits for 1 open child ticket' }).includes('Final review on hold: waits for 1 open child ticket'));
  assert.match(says({ explain: 'Watching until 2026-12-29 20:00 UTC' }), /Final review set for Dec (29|30)/);
  assert.ok(says({ explain: 'running now' }).includes('Final review runs now'));
  assert.ok(!says({ stage: 'done' }).includes('Final review'));
  assert.ok(!says({ nextReview: { at: Date.UTC(2099, 0, 1), why: 'watch' } }).includes('utcome review'), 'the two never show together');
});

test('a review waiting for a slot says its place; running and set win, no field changes nothing', () => {
  const says = over => { const o = one(head({ stage: 'ready', ...over })); return cardHtml(cardModel(o, { W: o })); };
  const here = { job: 'review', place: 2 };
  assert.ok(says({ hereLine: here }).includes('Final review is #2 in line'));
  assert.ok(says({ hereLine: here, explain: 'running now' }).includes('Final review runs now'));
  assert.ok(!says({ hereLine: here, explain: 'running now' }).includes('in line'));
  assert.match(says({ hereLine: here, explain: 'Watching until 2026-12-29 20:00 UTC' }), /Final review set for Dec (29|30)/);
  assert.ok(says({ hereLine: here, explain: 'held: O-2 waits out a fault' }).includes('Final review is #2 in line')); // in line comes before on hold
  assert.ok(says({ hereLine: { job: 'proof-check', place: 2 } }).includes('Final review is next')); // another job's place is not the review's
  assert.ok(says({}).includes('Final review is next') && !says({}).includes('in line'));
});
