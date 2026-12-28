// A run that only waits its turn for a free slot is in the line, not held: it draws the empty in-line well a ready ticket gets, never the
// hourglass. The hourglass stays for a wait on something else (a tool, a restart, a retry). The app reads the old and the new engine
// answer alike: an engine that sends no hold fields (pinned, kept here, lacks, needs, a starts-next or slots-full code) draws no error,
// no empty box and no stale label.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cellOf, headWord, noCtx } from '../web/model/cells.js';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';
import { cellRows, drawCells } from '../web/slot-cells.js';
import { holdNow } from '../web/model/home-plan.js';
import { ticketRow } from './helpers/rows.mjs';
import { makeDom } from './helpers/dom.mjs';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/held-why-live.json', import.meta.url), 'utf8'));
const held = why => ({ id: 'T-1', stage: 'held', why });
const NOW = Date.parse('2026-12-28T10:00:00Z');

test('a held run whose only reason is its turn for a free slot draws the in-line well, never the hourglass', () => {
  for (const why of ['waits for its turn', 'waits for a free machine', 'waits for a slot', 'Waits: no free slot',
    'waits for a free slot on this Mac or the other machine']) {
    assert.equal(cellOf(held(why)), 'n', why);
  }
  assert.equal(cellOf({ id: 'T-3', stage: 'waiting', explain: 'waits for a free slot on this Mac' }, { asking: new Set() }), 'n', 'a waiting ticket with no question reads the same');
});

test('every other wait keeps its look: a failure is failed, a merge is GitHub, a tool, a fault, a time or no reason is the hourglass', () => {
  assert.equal(cellOf(held(LIVE.forms.failure)), 'x');
  assert.equal(cellOf(held('waits too long for its turn, until 00:00 UTC')), 'x', 'a long wait for its turn is a problem, not the line');
  assert.equal(cellOf(held(LIVE.forms.merge)), 'g');
  for (const why of [LIVE.forms.release, LIVE.forms.transient, LIVE.forms.retry, 'waits for its turn at 22:15 UTC (15 min wait)', 'Waits its turn to open a pull request', null]) assert.equal(cellOf(held(why)), 'p', String(why));
});

test('a run marked in progress with no job: in the line while no slot is free, the hourglass only while it waits to restart', () => {
  const t = { id: 'R-1', stage: 'running', lane: 'main' }, live = new Set();
  assert.equal(cellOf(t, { live, slotWait: () => 'All 4 of the factory’s slots are in use' }), 'n');
  assert.equal(cellOf(t, { live, slotWait: () => null }), 'p');
  assert.equal(cellOf(t, { live }), 'p', 'no slot answer: as before');
  assert.equal(cellOf(t, { live: new Set(['R-1']), slotWait: () => 'full' }), 'r', 'a live run runs');
});

test("the in-line well's hover says it waits, with the engine's reason, and never Not started", () => {
  assert.equal(headWord('n', 'waits for a free slot'), 'Waiting');
  assert.equal(headWord('n'), 'Not started');
  const T = (id, parent, stage, extra = {}) => ticketRow(id, parent, stage, { lane: 'main', ...extra });
  const ts = [T('P', null, 'ready', { body: 'Done when\n- one\n' }), T('P-1', 'P', 'held', { line: 1, why: 'waits for a free slot on this Mac or the other machine' })];
  const by = Object.fromEntries(outcomes(ts).map(o => [o.id, o]));
  const m = cardModel(by.P, by, { ctx: noCtx() });
  assert.equal(m.lines[0].cells.find(c => c.id === 'P-1').c, 'n');
  const tip = cardHtml(m).match(/data-tk="P-1"[^>]*>.*?<span class="oc-tip">(.*?)<\/span><\/a>/)?.[1] ?? '';
  assert.match(tip, /<b class="w n">Waiting<\/b>/);
  assert.match(tip, /Waits for a free slot on this Mac or the other machine/);
  assert.doesNotMatch(tip, /Not started|hourglass/);
});

test('the cells answer of the new engine (no hold fields) and of the old one (with them) both draw, with no empty box', () => {
  const dom = makeDom('<span id="cells"></span>'), undo = dom.install();
  try {
    const host = dom.document.getElementById('cells');
    const old = { local: [null], remote: [null], pinned: { build: ['remote'] }, keptHere: ['A-1'],
      free: [{ kind: 'local', code: 'starts-next', why: 'A-1 starts here next' }],
      waiting: [{ ticket: 'W-1', code: 'slots-full', why: 'All slots are full: a free slot may host it', lacks: ['gpu'], needs: ['mac'] }] };
    drawCells(host, cellRows(old, NOW));
    assert.match(host.textContent, /a free slot may host it/, 'the old engine still shows its own words');
    const fresh = { local: [null], remote: [null], waiting: [{ ticket: 'W-2', title: 'Add a page', places: ['local', 'remote'] }, { ticket: 'W-3', why: '' }, null] };
    const rows = cellRows(fresh, NOW);
    assert.equal(rows.waiting, undefined, 'a waiting run with no words is not listed as an empty row');
    drawCells(host, rows);
    assert.doesNotMatch(host.textContent, /Waiting: |may host|starts here next/);
    assert.deepEqual(rows.groups.map(g => g.cells.map(c => c.line)), [['Free'], ['Free']]);
    assert.doesNotThrow(() => cellRows({ local: null, remote: [null], free: null, waiting: null }, NOW));
  } finally { undo(); }
});

test("the page's own plan reads a ticket with no reason, or the new engine's reason, as no hold of its own", () => {
  assert.deepEqual(holdNow({ id: 'A', stage: 'held' }, NOW, 1), {});
  assert.deepEqual(holdNow({ id: 'A', stage: 'held', explain: { code: 'slot' } }, NOW, 1), {});
  assert.deepEqual(holdNow({ id: 'A', stage: 'held', explain: 'waits for a free slot on this Mac or the other machine' }, NOW, 1), {});
});
