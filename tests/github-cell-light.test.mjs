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

test('a wait for its turn or a free machine is the in-line well; a wait for a time or a retry is a still waiting cell', () => {
  for (const why of ['waits for its turn', 'waits for a free machine']) { assert.equal(cellOf(held(why)), 'n', why); assert.ok(!lit(why), why); }
  for (const why of [LIVE.forms.transient, LIVE.forms.retry, 'Watching until 2027-02-01 10:00 UTC', null]) {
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

// GitHub's own read outranks the engine's words (live check of 2026-12-27: five turning cells had no check running).
const ci = (state, checks) => ({ pr: 7, state, checks });
const done = { status: 'completed', conclusion: 'success' };
const on = c => ({ ci: { 'T-1': c } });
test('checks all ended, or the pull request merged or closed: no turning light', () => {
  assert.equal(cellOf(held(LIVE.forms.checks), on(ci('open', [done, done]))), 'p');
  assert.equal(cellOf(held(LIVE.forms.checks), on(ci('merged', []))), 'p');
  assert.equal(cellOf(held(LIVE.forms.merge), on(ci('closed', []))), 'p');
  assert.equal(cellOf(held(LIVE.forms.checks), on(ci('open', [done, { status: 'completed', conclusion: 'failure' }]))), 'x');
});
test('a check queued or running keeps the turning light; an unread or stale read keeps the engine words', () => {
  assert.equal(cellOf(held(LIVE.forms.checks), on(ci('open', [done, { status: 'in_progress' }]))), 'g');
  assert.equal(cellOf(held(LIVE.forms.checks), on(ci('open', [done, { status: 'queued' }]))), 'g');
  assert.equal(cellOf(held(LIVE.forms.merge), on(ci('open', [done]))), 'g');
  assert.equal(cellOf(held(LIVE.forms.checks), on({ ...ci('merged', []), stale: true })), 'g');
  assert.equal(cellOf(held(LIVE.forms.checks), { ci: {} }), 'g');
});
