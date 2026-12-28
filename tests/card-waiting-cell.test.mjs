// A ticket the tracker marks in progress with no job running is never a running cell: while no slot is free it is in the line (the empty
// well a ready ticket gets) and its hover says "Waiting for a slot" with the reason; with a free slot it waits to restart (the hourglass).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { noCtx } from '../web/model/cells.js';
import { slotWait } from '../web/model/lanes.js';
import { cardHtml } from '../web/card/view.js';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, parent, stage, extra = {}) => ticketRow(id, parent, stage, { lane: 'main', ...extra });
// P-1 runs; P-2 is marked in progress on the tracker with no job (its pull request conflicted and it waits to build again).
const ts = [T('P', null, 'ready', { body: 'Done when\n- one\n' }), T('P-1', 'P', 'running', { line: 1 }), T('P-2', 'P', 'running', { line: 1 })];
const by = Object.fromEntries(outcomes(ts, { runs: [{ ticket: 'P-1', state: 'running' }] }).map(o => [o.id, o]));
const cfg = (slots, used, total = 4) => ({ key: 'repo', lanes: [{ id: 'main', values: [], slots, used }], pools: [], total, cap: 4 });
const card = stats => cardModel(by.P, by, { ctx: { ...noCtx(), slotWait: lane => slotWait(stats.cfg, lane, stats.stats) } });
const tipOf = (m, id) => cardHtml(m).match(new RegExp(`data-tk="${id}"[^>]*>.*?<span class="oc-tip">(.*?)</span></a>`))?.[1] ?? '';

test('why no slot is free: the factory full, a hot Mac, the stream full, or null when one is free', () => {
  assert.equal(slotWait(cfg(2, 1), 'main', { slots: { used: 4, total: 4 } }), 'All 4 of the factory’s slots are in use');
  assert.equal(slotWait(cfg(2, 1), 'main', { slots: { used: 2, total: 2 }, heat: { reason: 'hot', total: 2, settings: 4 } }), 'Mac is hot: the factory runs 2 slots, all in use');
  assert.equal(slotWait(cfg(2, 2), 'main', { slots: { used: 2, total: 4 } }), 'All 2 of Main’s slots are in use');
  assert.equal(slotWait(cfg(0, 0), 'main', { slots: { used: 0, total: 4 } }), 'No slots: its work waits until it has one');
  assert.equal(slotWait(cfg(1, 0), 'main', { slots: { used: 1, total: 4 } }), null);
  assert.equal(slotWait(null, 'main', null), null);
});

test('the cell says Waiting for a slot with the reason when none is free, else Waiting to restart, and never Running', () => {
  const full = card({ cfg: cfg(1, 1), stats: { slots: { used: 1, total: 4 } } });
  const cell = full.lines[0].cells.find(c => c.id === 'P-2');
  assert.equal(cell.c, 'n', 'a run in the line: the empty well, no hourglass');
  const tip = tipOf(full, 'P-2');
  assert.match(tip, /<b class="w n">Waiting for a slot<\/b>/);
  assert.match(tip, /All 1 of Main’s slots are in use/);
  assert.doesNotMatch(tip, />Running</);

  const free = card({ cfg: cfg(2, 1), stats: { slots: { used: 1, total: 4 } } });
  assert.equal(free.lines[0].cells.find(c => c.id === 'P-2').c, 'p');
  const tip2 = tipOf(free, 'P-2');
  assert.match(tip2, /<b class="w p">Waiting to restart<\/b>/);
  assert.match(tip2, /No job runs it now/);
  // The running one beside it still says Running.
  assert.match(tipOf(free, 'P-1'), /<b class="w r">Running<\/b>/);
});

test('the waiting cell has its own look: no accent, a muted hourglass, no light', () => {
  const css = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
  const rule = css.match(/\.c\.p \{([^}]*)\}/)?.[1] ?? '';
  assert.doesNotMatch(rule, /--acc/, 'a waiting cell is not drawn in the running accent');
  assert.match(rule, /--cell-glyph:var\(--wait-mark\)/);
  assert.match(readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /--wait-mark:url\(/);
});
