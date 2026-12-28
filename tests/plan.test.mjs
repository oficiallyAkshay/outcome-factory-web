import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutPlan, swimlanes, forecast } from '../web/model/plan.js';
import { planTabHtml } from '../web/views/plan.js';
import { ticketRow } from './helpers/rows.mjs';

const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
const H = 36e5, DAY = 864e5;
const T = (id, stage = 'ready', more = {}) => ticketRow(id, undefined, stage, { title: `Ticket ${id}`, rank: 0, updated: now - H, blockers: [], ...more });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('independent tickets wrap into a grid, not one column', () => {
  const ks = Array.from({ length: 20 }, (_, i) => T(`A-${i}`, i < 5 ? 'done' : 'ready'));
  const l = layoutPlan(ks, { byId: {} });
  assert.equal(l.edges.length, 0);
  assert.ok(new Set(l.nodes.map(n => n.x)).size >= 3);
  assert.ok(l.width <= 4 * 236);
  assert.ok(l.nodes.find(n => n.t.id === 'A-0').y < l.nodes.find(n => n.t.id === 'A-10').y); // done first
});

test('chains use longest-path columns and edges', () => {
  const ks = [T('A'), T('B', 'ready', { blockers: ['A'] }), T('C', 'ready', { blockers: ['A', 'B'] }), T('Z')];
  const l = layoutPlan(ks, { byId: {} });
  const col = id => l.nodes.find(n => n.t.id === id).col;
  assert.deepEqual([col('A'), col('B'), col('C')], [0, 1, 2]);
  assert.equal(l.edges.length, 3);
  assert.equal(l.depth, 3);
  assert.equal(l.alone, 1);
});

test('nodes never overlap, with stubs and a cycle', () => {
  const by = { X: T('X', 'done', { parent: 'P' }) };
  const ks = [T('A', 'ready', { blockers: ['X', 'B'] }), T('B', 'ready', { blockers: ['A'] }), T('C', 'waiting', { blockers: ['A'] }), T('D'), T('E')];
  const l = layoutPlan(ks, { byId: by });
  const all = [...l.nodes, ...l.stubs];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(!overlap(all[i], all[j]), `${i} ${j}`);
  assert.deepEqual(l.stubs.map(s => s.id), ['X']);
  assert.ok(l.edges.some(e => e.external && e.from === 'X' && e.to === 'A'));
});

test('many outside blockers roll up into one stub', () => {
  const ks = [T('A', 'ready', { blockers: Array.from({ length: 30 }, (_, i) => `O-${i}`) }), T('B', 'ready', { blockers: ['A'] })];
  const l = layoutPlan(ks, { byId: {} });
  assert.ok(l.stubs.length <= 13);
  assert.ok(l.stubs.some(s => s.id === '__more'));
});

test('swimlanes: rows per lane, overlapping runs stack, asks get a row', () => {
  const ks = [T('A'), T('B'), T('C', 'waiting', { updated: now - 2 * H })];
  const runs = [
    { id: 1, ticket: 'A', lane: 'l1', state: 'done', started: now - 3 * H, ended: now - 1 * H },
    { id: 2, ticket: 'B', lane: 'l1', state: 'running', started: now - 2 * H, ended: null },
    { id: 3, ticket: 'B', lane: 'l2', state: 'failed', started: now - 30 * DAY, ended: now - 29 * DAY },
    { id: 4, ticket: 'OTHER', lane: 'l1', state: 'done', started: now - H, ended: now },
  ];
  const rows = swimlanes(ks, runs, { now, days: 7 });
  assert.deepEqual(rows.map(r => r.lane), ['l1', 'Needs you']);
  assert.equal(rows[0].subrows, 2);
  assert.deepEqual(rows[0].bars.map(b => b.sub), [0, 1]);
  assert.ok(rows[0].bars[1].left > rows[0].bars[0].left && rows[0].bars[1].left < 1);
  assert.equal(rows[1].asks.length, 1);
});

test('the Plan tab draws the home graph component and a forecast ahead of now, not the past week', () => {
  const ks = [T('A', 'done'), T('B', 'waiting', { blockers: ['A'] }), T('C', 'running')];
  const html = planTabHtml({ id: 'O', kids: ks }, { now });
  assert.match(html, /id="graph-canvas"/);
  assert.match(html, /When the rest happens/);
  assert.doesNotMatch(html, /Last 7 days/);
});
test('forecast: dated work runs at the recent pace within the slots; a question holds what waits behind it; a hand step is dated when it reaches you', () => {
  const avg = 10 * 60e3;
  const ks = [T('A', 'ready'), T('B', 'ready', { blockers: ['A'] }), T('Q', 'waiting'), T('H', 'ready', { blockers: ['Q'] }), T('P', 'ready', { title: 'Hand step: sign in', blockers: ['A'] }), T('Z', 'ready', { blockers: ['P'] }), T('D', 'done')];
  const f = forecast(ks, { now, avg, slots: 1 });
  const r = id => f.rows.find(x => x.t.id === id);
  assert.equal(r('A').a, now); assert.equal(r('A').b, now + avg);
  assert.equal(r('B').a, now + avg); // after A, one slot
  assert.equal(r('Q').kind, 'ask');
  assert.equal(r('H').kind, 'after-you'); assert.equal(r('H').a, null); assert.equal(r('H').by, 'Q');
  assert.equal(r('P').kind, 'will-ask'); assert.equal(r('P').a, now + avg);
  assert.equal(r('Z').kind, 'after-you');
  assert.equal(f.done, 1); assert.equal(f.finish, null); // an answer decides the end
  assert.equal(forecast([T('A', 'ready'), T('B', 'ready')], { now, avg, slots: 2 }).finish, now + avg);
});
test('planTabHtml: empty and escaping', () => {
  assert.match(planTabHtml({ id: 'O', kids: [] }, { now }), /No tickets yet/);
  const html = planTabHtml({ id: 'O', title: 'O', kids: [T('A', 'ready', { title: '<img src=x>' })], live: [] }, { now });
  assert.ok(!html.includes('<img'));
});
