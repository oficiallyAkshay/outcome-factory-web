// A Done-when line sits under the line it depends on: the engine names each line's parents (`parents`, the line numbers, on a
// ticket read; `after`, the keys of the lines its After row names, on the list), and the card draws its lines as a tree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { same } from './helpers/same.mjs';
import { readFileSync } from 'node:fs';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml } from '../web/card/view.js';
import { cardModel } from './helpers/ctx.mjs';
import { ticketRow as T } from './helpers/rows.mjs';

const byOf = ts => Object.fromEntries(outcomes(ts).map(o => [o.id, o]));
// An outcome whose lines are records: [text, key, after keys] each; its tickets sit on lines 1 and 3.
const card = (recs, { parents = false } = {}) => {
  const body = `Done when\n${recs.map(([t]) => `- ${t}`).join('\n')}\n`;
  const lines = recs.map(([text, key, after], i) => ({ line: i + 1, state: 'open', text, key, ...(parents ? { parents: after ?? [] } : { after: after ?? null }) }));
  const by = byOf([T('P', null, 'ready', { body, lines }), T('a', 'P', 'ready', { line: 1 }), T('c', 'P', 'running', { line: 3 })]);
  const m = cardModel(by.P, by);
  return { m, html: cardHtml(m) };
};
const rowOf = (html, text) => html.split('<div class="oc-row').slice(1).find(r => r.includes(`<span class="lb">${text}</span>`));

test('a 3-level tree: each child sits 22 px in under its parent, joined by guide lines from the parent\'s mark to the child\'s', () => {
  // Line order: Root, Mid (after root), Leaf (after mid), Other (no parent), Twin (after root).
  const { m, html } = card([['Root', 'root'], ['Mid', 'mid', ['root']], ['Leaf', 'leaf', ['mid']], ['Other', 'other'], ['Twin', 'twin', ['root']]]);
  assert.deepEqual(m.lines.map(l => [l.text, l.tree.d]), [['Root', 0], ['Mid', 1], ['Leaf', 2], ['Twin', 1], ['Other', 0]], 'a child follows its parent; a line with no parent keeps its order at the top level');
  assert.deepEqual(m.lines.map(l => l.cells.map(c => c.id)), [['a'], [], ['c'], [], []], 'each line keeps its own tickets');
  // The indent: 22 px a level, set on the row.
  assert.match(rowOf(html, 'Root'), /^ tree" style="--d:0" data-line(?: data-proof="[^"]*")? tabindex="0">/);
  assert.match(rowOf(html, 'Mid'), /^ tree" style="--d:1" data-line(?: data-proof="[^"]*")? tabindex="0">/);
  assert.match(rowOf(html, 'Leaf'), /^ tree" style="--d:2" data-line(?: data-proof="[^"]*")? tabindex="0">/);
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  assert.match(css, /\.oc-row\.tree \{[^}]*padding-left:calc\(var\(--c-px\) \+ var\(--d\) \* 22px\)/, 'the indent is 22 px a level');
  assert.match(css, /\.oc-row \.gd \{[^}]*var\(--line3\)/, 'a guide is a thin --line3 line');
  // The guides: a parent draws down from its mark; a child draws its elbow in to its own mark; a later sibling's line runs through.
  const gds = r => [...r.split('</div>')[0].matchAll(/<i class="gd ([a-z ]+)" style="--k:(\d+)"><\/i>/g)].map(x => `${x[1]}@${x[2]}`);
  assert.deepEqual(gds(rowOf(html, 'Root')), ['dn@1'], 'the root draws down from its mark');
  assert.deepEqual(gds(rowOf(html, 'Mid')), ['e more@1', 'dn@2'], 'Mid: its elbow goes on to Twin below, and it draws down to Leaf');
  assert.deepEqual(gds(rowOf(html, 'Leaf')), ['v@1', 'e@2'], 'Leaf: Root\'s line to Twin runs through, then its own elbow ends at it');
  assert.deepEqual(gds(rowOf(html, 'Twin')), ['e@1'], 'the last child ends the line');
  assert.deepEqual(gds(rowOf(html, 'Other')), [], 'a top-level line with no child draws no guide');
  assert.match(rowOf(html, 'Leaf'), /<span class="tks"><a class="c [a-z]+ oc-tk/, 'the ticket squares stay in the row\'s right column');
  // The same tree from the ticket read's `parents` numbers.
  const p = card([['Root', 'root'], ['Mid', 'mid', [1]], ['Leaf', 'leaf', [2]], ['Other', 'other'], ['Twin', 'twin', [1]]], { parents: true });
  same(p.html, html);
});

test('a line with two parents sits under its first parent only, and its hover lists the others under Needs', () => {
  const { m, html } = card([['Schema', 'schema'], ['Data', 'data'], ['Import', 'import', ['data', 'schema']]]);
  assert.deepEqual(m.lines.map(l => [l.text, l.tree.d]), [['Schema', 0], ['Data', 0], ['Import', 1]], 'under Data, its first parent, never under Schema');
  assert.equal((html.match(/<span class="lb">Import<\/span>/g) ?? []).length, 1, 'drawn once');
  assert.deepEqual(m.lines[2].needs, ['Schema']);
  const row = rowOf(html, 'Import');
  assert.match(row, /^ tree"[^>]*data-why data-line(?: data-proof="[^"]*")? tabindex="0">/, 'its row takes a hover');
  assert.match(row, /<span class="oc-tip"><span class="n">Needs<\/span><span class="wt">Schema<\/span><\/span>/);
  assert.doesNotMatch(rowOf(html, 'Schema'), /gd|data-why/, 'the other parent draws no guide to it');
  assert.match(rowOf(html, 'Data'), /<i class="gd dn" style="--k:1"><\/i>/);
});

test('a card whose lines have no parents draws exactly as today', () => {
  const plain = card([['One', 'one'], ['Two', 'two'], ['Three', 'three']]);
  assert.doesNotMatch(plain.html, /tree|class="gd|--d:|Needs/);
  assert.deepEqual(plain.m.lines.map(l => [l.text, 'tree' in l, 'needs' in l]), [['One', false, false], ['Two', false, false], ['Three', false, false]]);
  // Records with no parent field at all, an empty `parents` and a refused After row (`{ reason }`, a cycle) all draw the same card.
  const bare = byOf([T('P', null, 'ready', { body: 'Done when\n- One\n- Two\n- Three\n', lines: [1, 2, 3].map(n => ({ line: n, state: 'open', text: ['One', 'Two', 'Three'][n - 1] })) }), T('a', 'P', 'ready', { line: 1 }), T('c', 'P', 'running', { line: 3 })]);
  same(cardHtml(cardModel(bare.P, bare)), plain.html);
  same(card([['One', 'one'], ['Two', 'two'], ['Three', 'three']], { parents: true }).html, plain.html);
  const refused = card([['One', 'one', { reason: 'the After rows make a cycle' }], ['Two', 'two'], ['Three', 'three']]);
  same(refused.html, plain.html);
});
