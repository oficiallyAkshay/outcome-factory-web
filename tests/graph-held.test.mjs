// The ticket graph inside an outcome: a ready ticket held by a blocker that is not done looks held (the outcome card's wait dash) and its
// tip names each open blocker by number, title and stage, as the card's held cell does. When its blockers are done it looks ready again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';
import { graphCardHtml } from '../web/graph/render.js';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, parent, stage, extra = {}) => ticketRow(id, parent, stage, { title: `Title ${id}`, ...extra });
const ctx = { asking: null, reading: new Map(), paused: false };
const P = T('P', null, 'running', { body: 'Done when\n- one\n- two\n' });
const runs = ts => ts.filter(t => t.stage === 'running').map(t => ({ ticket: t.id, state: 'running' }));
const node = (ts, id, focus = 'P') => {
  const g = graphData(outcomes(ts, { now: 5, runs: runs(ts) }), { now: 5, focus, ctx });
  return graphCardHtml(g.nodes.find(n => n.id === id));
};
const tipOf = html => html.match(/<div class="ptip wtip"[\s\S]*?<\/div>/)?.[0] ?? '';

test('a ready ticket that waits on an open blocker is a held node', () => {
  const html = node([P, T('a', 'P', 'running', { line: 1 }), T('b', 'P', 'ready', { line: 2, blockers: ['a'] })], 'b');
  assert.match(html, /^<div class="gn ticket open[^"]*\bwait\b/, 'the held class');
  assert.match(html, /<svg class="wring"/, 'the dashed edge');
});

test('the held node\'s tip names each open blocker by number, title and stage', () => {
  const html = node([P, T('a', 'P', 'running', { line: 1 }), T('c', 'P', 'stopped', { line: 1, intent: 'failed' }), T('b', 'P', 'ready', { line: 2, blockers: ['a', 'c'] })], 'b');
  const tip = tipOf(html);
  assert.match(tip, /Waits on <b>a<\/b> Title a<i> · running<\/i>/);
  assert.match(tip, /Waits on <b>c<\/b> Title c<i> · failed<\/i>/);
});

test('a hold that comes from a waiting outcome says so', () => {
  const ts = [T('A', null, 'running', { body: 'Done when\n- a\n' }), T('a1', 'A', 'running', { line: 1 }),
    T('Q', null, 'ready', { body: 'Done when\n- q\n', blockers: ['a1'] }), T('q1', 'Q', 'ready', { line: 1 }), T('q2', 'Q', 'ready', { line: 1 })];
  assert.match(tipOf(node(ts, 'q1', 'Q')), /Its outcome waits on <b>a1<\/b> Title a1<i> · running<\/i>/);
});

test('a ready ticket whose blockers are all done has no held class and no wait line', () => {
  const html = node([P, T('a', 'P', 'done', { line: 1 }), T('b', 'P', 'ready', { line: 2, blockers: ['a'] })], 'b');
  assert.doesNotMatch(html, /\bwait\b|wring|Waits on/);
  assert.match(html, /^<div class="gn ticket open( k-[a-z]+)?"/, 'it looks ready');
});

test('the held edge is drawn by the outcome card\'s wire rule: one rule, one dash', () => {
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  const rules = [...css.matchAll(/([^{}]+)\{[^}]*stroke-dasharray:1\.5 1\.5[^}]*\}/g)].map(m => m[1].trim());
  const shared = rules.find(sel => sel.includes('.oc-wires .wr'));
  assert.ok(shared?.includes('.gn.wait .wring rect'), 'the graph node shares the wire rule');
  assert.match(css, /\.gn\.wait \.wring rect, \.oc-wires \.wr \{ fill:none; stroke:var\(--edge\); stroke-width:1; stroke-dasharray:1\.5 1\.5 \}/);
  const graph = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.doesNotMatch(graph, /\.wring[^{]*\{[^}]*stroke/, 'no second dash in the graph sheet');
});
