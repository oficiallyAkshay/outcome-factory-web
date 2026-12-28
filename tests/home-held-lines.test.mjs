// Home draws one line between two rows when an open outcome of one holds up outcomes of the other, also when the held row has other work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homePlan } from '../web/model/home-plan.js';
import { homeHtml } from '../web/views/home.js';
import { demoData } from '../web/model/home-data.js';
import { ticketRow } from './helpers/rows.mjs';

const now = Date.UTC(2026, 11, 22, 15, 0);
const T = (id, lane, o = {}) => ticketRow(id, undefined, 'ready', { lane, job: 'build', rank: 0, blockers: [], ...o });
const lanes = [{ id: 'a', slots: 1, off: false }, { id: 'b', slots: 1, off: false }];
const O = (id, lane, o = {}) => T(id, lane, { job: 'outcome', title: `Parent: ${id}`, lines: [{ text: 'l', state: 'open' }], ...o });
const rows = extra => [O('P', 'a'), T('p1', 'a', { parent: 'P' }), O('H1', 'b', { blockers: ['P'] }), T('h1', 'b', { parent: 'H1' }), T('w1', 'b'), T('w2', 'b'), ...extra];
const plan = list => homePlan(list, { lanes, total: 2, now });

test('a held outcome in a row with other work gets one line, from where the blocking outcome ends', () => {
  const p = plan(rows([]));
  assert.equal(p.holdLines.length, 1);
  const h = p.holdLines[0];
  assert.deepEqual([h.from, h.to, h.blocker.id, h.held.map(x => x.id)], ['a', 'b', 'P', ['H1']]);
  assert.ok(h.at != null && h.at > 0, 'it starts when the blocking outcome ends');
});
test('two held outcomes of one row give one line that lists both', () => {
  const p = plan(rows([O('H2', 'b', { blockers: ['P'] }), T('h2', 'b', { parent: 'H2' })]));
  assert.equal(p.holdLines.length, 1);
  assert.deepEqual(p.holdLines[0].held.map(x => x.id).sort(), ['H1', 'H2']);
});
test('a blocking outcome with no date yet still gives a line, with no time', () => {
  const p = plan(rows([]).map(t => (t.id === 'p1' ? { ...t, stage: 'stopped' } : t)));
  assert.equal(p.holdLines.length, 1);
  assert.equal(p.holdLines[0].at, null);
});
test('no line for work in one row, or for a closed outcome', () => {
  assert.equal(plan(rows([]).map(t => (t.id === 'H1' ? { ...t, lane: 'a' } : t))).holdLines.length, 0);
  assert.equal(plan(rows([]).map(t => (t.id === 'P' ? { ...t, stage: 'done' } : t))).holdLines.length, 0);
});
test('the page draws the line, and pointing at it names the blocker and lists the held outcomes', () => {
  const D = demoData(now), [a, b] = D.streams;
  const html = homeHtml({ ...D, holds: [{ from: a.id, to: b.id, blocker: { id: 'P', title: 'Parent: App public' }, at: 5, held: [{ id: 'H1', title: 'Parent: One' }, { id: 'H2', title: 'Parent: Two' }] }] }, { now });
  assert.equal((html.match(/class="hx-hold"/g) ?? []).length, 1);
  assert.match(html, /App public holds 2 outcomes in /);
  assert.match(html, /<small>One<\/small>/); assert.match(html, /<small>Two<\/small>/);
  assert.match(html, /at the earliest/);
  const none = homeHtml({ ...D, holds: [{ from: a.id, to: b.id, blocker: { id: 'P', title: 'App public' }, at: null, held: [{ id: 'H1', title: 'One' }] }] }, { now });
  assert.match(none, /No date yet/); assert.match(none, /hx-hold undated/);
});
