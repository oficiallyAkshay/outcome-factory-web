// A ticket whose answer was sent and not yet read shows its own cell, "Reading your answer" (look B): the accent
// running look with a moving light around a speech bubble. A ticket that waits on a merge keeps the merge cell, one that waits on your
// answer keeps the question cell, and the rail, the graph, the plan and the card draw the same letter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cellOf, CELL_WORD, cellWord } from '../web/model/cells.js';
import { READING_LINE, cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';
import { cellHtml } from '../web/ui/cells.js';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';
import { graphCardHtml } from '../web/graph/render.js';
import { outcomeMarks, stageCell } from '../web/views/shared.js';
import { railHtml } from '../web/views/rail.js';

const T = (id, stage, extra = {}) => ({ id, stage, title: id, body: '', updated: 1, ...extra });
const reading = new Map([['A', { at: 1 }]]);
const ctx = { asking: new Set(['Q']), reading, paused: false };
const ts = [T('P', 'ready', { body: 'Done when\n- one\n' }), T('A', 'waiting', { parent: 'P', line: 1 }), T('G', 'held', { parent: 'P', line: 1 }), T('Q', 'waiting', { parent: 'P', line: 1 })];
const outs = outcomes(ts), by = Object.fromEntries(outs.map(o => [o.id, o]));
const letterOf = html => html.match(/class="c ([a-z])/)[1];

test('the answered ticket has its own cell and word; merge and question cells keep theirs', () => {
  assert.equal(cellOf(ts[1], ctx), 'a');
  assert.equal(cellOf(ts[2], ctx), 'g', 'a real merge or check wait');
  assert.equal(cellOf(ts[3], ctx), 'q', 'waits on your answer');
  assert.equal(cellOf(ts[1], { ...ctx, reading: new Map() }), 'g', 'once the read ends the tracker decides again');
  assert.equal(cellWord('a'), READING_LINE, 'the legend word is the card badge words');
  assert.equal(CELL_WORD.g, 'waits on a merge or a check');
});

test('the card: the cell, its hover lines, and no merge counted for it', () => {
  const m = cardModel(by.P, by, { ctx });
  const c = m.lines[0].cells.find(x => x.id === 'A');
  assert.equal(c.c, 'a');
  assert.equal(m.lines[0].cells.find(x => x.id === 'G').c, 'g');
  assert.equal(m.lines[0].cells.find(x => x.id === 'Q').c, 'q');
  const html = cardHtml(m);
  assert.match(html, /class="c a oc-tk[^"]*"[^>]*data-tk="A"[\s\S]*?<b class="w a">Reading your answer<\/b>[\s\S]*?Back to work once it reads it/);
  assert.match(cellHtml('a'), /class="trace"/, 'the moving light');
  const onlyRead = { asking: new Set(), reading, paused: false }, solo = outcomes(ts.slice(0, 2)), sby = Object.fromEntries(solo.map(o => [o.id, o]));
  assert.equal(cardModel(sby.P, sby, { ctx: onlyRead }).ci, false, 'an answer being read is not GitHub work');
});

test('rail, graph and plan draw the same cell as the card', () => {
  assert.equal(outcomeMarks(by.P, { byOut: by, ctx }).seg.includes('a'), true, 'rail marks');
  assert.match(railHtml(outs, null, { byOut: by, ctx }), /class="c a"/, 'rail');
  assert.equal(letterOf(stageCell(ts[1], false, ctx)), 'a', 'outcome page ticket cell');
  const g = graphData(outs, { focus: 'P', ctx });
  const node = g.nodes.find(n => n.id === 'A');
  assert.equal(letterOf(graphCardHtml(node)), 'a', 'graph and plan ticket node');
  assert.equal(letterOf(graphCardHtml(g.nodes.find(n => n.id === 'G'))), 'g');
});

test('css: the accent running look with a speech bubble; reduced motion keeps the bubble and stops the light', () => {
  const css = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
  const rule = css.match(/\.c\.a \{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /--cell-light:var\(--acc\)/);
  assert.match(rule, /--cell-glyph:var\(--bubble\)/);
  assert.match(readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /--bubble:url\(/);
  assert.match(css, /prefers-reduced-motion:reduce\) \{ \.c > \.trace rect \{ animation:none/);
});
