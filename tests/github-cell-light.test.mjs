// A GitHub cell turns only while GitHub is working: the checks of the pull request run or its merge is under way.
// Live shape: the engine's explain forms (tests/fixtures/held-why-live.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cellOf, headWord } from '../web/model/cells.js';
import { cellHtml } from '../web/ui/cells.js';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/held-why-live.json', import.meta.url), 'utf8'));
const held = why => ({ id: 'T-1', stage: 'held', why });
const lit = why => cellHtml(cellOf(held(why))).includes('class="trace"');

test('checks running or a merge under way: the GitHub cell turns', () => {
  for (const why of [LIVE.forms.checks, LIVE.forms.merge]) { assert.equal(cellOf(held(why)), 'g'); assert.ok(lit(why), why); }
});

test('a merged ticket that waits for a live check is a still waiting cell with no GitHub mark', () => {
  assert.equal(cellOf(held(LIVE.forms.release)), 'p');
  assert.ok(!lit(LIVE.forms.release));
  assert.equal(headWord('p', LIVE.forms.release), 'Waiting');
});

test('a wait for a machine, a time or a retry is a still waiting cell', () => {
  for (const why of ['waits for its turn', 'waits for a free machine', LIVE.forms.transient, LIVE.forms.retry, 'Watching until 2027-02-01 10:00 UTC', null]) {
    assert.equal(cellOf(held(why)), 'p', String(why)); assert.ok(!lit(why), String(why));
  }
});

test('a ticket parked because its checks failed or were cancelled shows no turning light', () => {
  assert.equal(cellOf(held(LIVE.forms.failure)), 'x');
  assert.ok(!lit(LIVE.forms.failure));
  assert.equal(cellOf({ id: 'T-2', stage: 'stopped', intent: 'cancelled' }), 'n');
});

test('a waiting ticket with no open question reads its reason too', () => {
  const ctx = { asking: new Set() };
  assert.equal(cellOf({ id: 'T-3', stage: 'waiting', explain: LIVE.forms.release }, ctx), 'p');
  assert.equal(cellOf({ id: 'T-3', stage: 'waiting', explain: LIVE.forms.checks }, ctx), 'g');
});
