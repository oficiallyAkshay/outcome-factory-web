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
import { graphCardHtml, segOfStages } from '../web/graph/render.js';
import { outcomeMarks, stageCell } from '../web/views/shared.js';
import { railHtml } from '../web/views/rail.js';
import { headHtml, ticketsHtml } from '../web/views/outcome.js';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, stage, extra = {}) => ticketRow(id, undefined, stage, extra);
const reading = new Map([['A', { at: 1 }]]);
const ctx = { asking: new Set(['Q']), reading, paused: false };
const ts = [T('P', 'ready', { body: 'Done when\n- one\n' }), T('A', 'waiting', { parent: 'P', line: 1, explain: 'waits for checks on pull request 12' }), T('G', 'held', { parent: 'P', line: 1, why: 'waits for checks on pull request 12' }), T('Q', 'waiting', { parent: 'P', line: 1 })];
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

test('the outcome head strip and the tickets table say the same, by cell and by word', () => {
  assert.match(headHtml(by.P, 'tickets', 0, { now: 5, byOut: by, ctx }), /class="c a"[^>]*data-t="A"/, 'head strip');
  assert.match(headHtml(by.P, 'tickets', 0, { now: 5, byOut: by }), /class="c q"[^>]*data-t="A"/, 'the read ended: the tracker cell again');
  const table = ticketsHtml(by.P, { now: 5, ctx }), row = id => table.split('<tr ').find(r => r.includes(`data-ticket="${id}"`));
  assert.match(row('A'), /class="c a"[\s\S]*<span class="sr">Reading your answer<\/span>/);
  assert.match(row('Q'), /<span class="sr">Needs you<\/span>/);
});

test('the graph says it in words, and the nested graph and its frame cells draw it too', () => {
  const nodes = d => Object.fromEntries(d.nodes.map(n => [n.id, n]));
  const flat = nodes(graphData(outs, { focus: 'P', ctx })), nest = nodes(graphData(outs, { nest: true, ctx }));
  for (const [at, n] of [['focused', flat], ['nested', nest]]) {
    assert.match(graphCardHtml(n.A), /class="c a"[\s\S]*<span class="sw">Reading your answer<\/span>/, at);
    assert.doesNotMatch(graphCardHtml(n.G), /Reading your answer/, at);
    assert.equal(letterOf(graphCardHtml(n.Q)), 'q', at);
  }
  assert.equal(segOfStages(['waiting', 'waiting', 'held'], [null, null, 'waits for checks on pull request 12'], [true, false, false]), 'aqg', 'frame cells');
});

test('css: the accent running look with a speech bubble; reduced motion keeps the bubble and stops the light', () => {
  const css = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
  const rule = css.match(/\.c\.a \{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /--cell-light:var\(--acc\)/);
  assert.match(rule, /--cell-glyph:var\(--bubble\)/);
  assert.match(readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /--bubble:url\(/);
  assert.match(css, /prefers-reduced-motion:reduce\) \{ \.c > \.trace rect \{ animation:none/);
});
