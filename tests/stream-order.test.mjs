// The order numbers of a workstream, and what the unplaced workstream shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runOrder } from '../web/model/tickets.js';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { graphData } from '../web/model/graph-data.js';
import { graphHtml } from '../web/views/graph-chrome.js';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, parent, stage = 'ready', more = {}) => ticketRow(id, parent, stage, { outcome: parent ?? id, intent: stage === 'done' ? 'closed' : 'open', job: 'build', kind: 'work', blockers: [], rank: 0, lane: 'os', ...more });
const O = (id, order, more = {}) => T(id, null, 'ready', { job: 'review', order, body: 'Done when\n- a\n', ...more });
const lanes = { lanes: [{ id: 'os' }, { id: 'app' }, { id: 'unplaced', catchAll: true }] };
const inLine = place => Object.entries(place).sort((a, b) => a[1] - b[1]).map(([id]) => id);

test('the open cells of one workstream are numbered 1, 2, 3 with no gap over its whole work tree, by outcome order before rank', () => {
  const ts = [
    O('P-1', 0), T('P-11', 'P-1', 'ready', { rank: 1 }), T('P-12', 'P-1', 'done'), T('P-13', 'P-1', 'running'), T('P-14', 'P-1', 'ready', { job: 'owner' }),
    O('P-2', 1), T('P-21', 'P-2', 'ready', { rank: 99 }), T('P-22', 'P-2', 'new', { intent: 'held', rank: 500 }),
    O('P-3', 0, { lane: 'app' }), T('P-31', 'P-3', 'ready', { lane: 'app' }),
  ];
  const place = runOrder(ts, [], lanes);
  assert.deepEqual(inLine(Object.fromEntries(Object.entries(place).filter(([id]) => id !== 'P-31'))), ['P-11', 'P-21', 'P-22'], 'the first outcome first, the held ticket last; no number for a done, running or For you cell, or an outcome');
  assert.deepEqual([place['P-11'], place['P-21'], place['P-22'], place['P-31']], [1, 2, 3, 1], 'each workstream starts at 1');
});

test('a ticket that waits, on a ticket or through its outcome, gets its place after what it waits on', () => {
  const ts = [
    O('P-1', 0, { blockers: ['P-2'] }), T('P-11', 'P-1', 'ready', { rank: 900 }),
    O('P-2', 1), T('P-21', 'P-2', 'ready', { rank: 5 }), T('P-22', 'P-2', 'ready', { rank: 50, blockers: ['P-21'] }),
    O('P-3', 2), T('P-31', 'P-3', 'ready'),
  ];
  const place = runOrder(ts, [], lanes);
  assert.deepEqual(inLine(place), ['P-21', 'P-31', 'P-22', 'P-11']);
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const cell = cardModel(by['P-2'], by, { place }).lines.flatMap(l => l.cells).find(c => c.id === 'P-22');
  assert.deepEqual([cell.place, cell.after], [3, 'P-21'], 'the waiting cell shows its number and still says what it waits on');
});

test('the engine list heads the line, and a child outcome with no order goes after the top outcomes older than it', () => {
  const ts = [
    O('P-10', 0), T('P-11', 'P-10', 'ready'),
    O('P-20', 1), T('P-21', 'P-20', 'ready'),
    T('P-30', 'P-10', 'ready', { job: 'review', outcome: 'P-10' }), T('P-31', 'P-30', 'ready', { rank: 900 }),
  ];
  assert.deepEqual(inLine(runOrder(ts, [], lanes)), ['P-11', 'P-21', 'P-31']);
  assert.deepEqual(inLine(runOrder(ts, [{ ticket: 'P-21', lane: 'os' }], lanes)), ['P-21', 'P-11', 'P-31']);
});

test('the unplaced workstream shows open outcomes only, alone and as a band among all workstreams', () => {
  const u = { lane: 'unplaced' };
  const ts = [
    O('P-1', 0), T('P-11', 'P-1', 'done'),
    O('U-1', 0, u), T('U-11', 'U-1', 'ready', u),
    O('U-2', 1, { ...u, stage: 'done' }), T('U-21', 'U-2', 'done', u),
    T('U-31', 'U-3', 'done', u), T('U-41', 'U-4', 'ready', u), // U-3 is a parent the page does not hold, all done; U-4 is cancelled
  ];
  const outs = outcomes(ts, { now: 10, cancelled: new Set(['U-4']) });
  const keys = ws => graphData(outs, { now: 10, lanes, ws }).nodes.filter(n => n.kind === 'outcome').map(n => n.key).sort();
  assert.deepEqual(keys('unplaced'), ['U-1']);
  assert.deepEqual(keys(null), ['P-1', 'U-1'], 'another workstream keeps its recently finished outcome');
});

test('an unplaced workstream with nothing open stays itself and says so, never every workstream', () => {
  const ts = [O('P-1', 0), T('P-11', 'P-1', 'ready'), O('U-2', 1, { lane: 'unplaced', stage: 'done' }), T('U-21', 'U-2', 'done', { lane: 'unplaced' })];
  const g = graphData(outcomes(ts, { now: 10 }), { now: 10, lanes, ws: 'unplaced' });
  assert.equal(g.ws, 'unplaced'); assert.deepEqual(g.nodes, []);
  assert.match(graphHtml(g, { ws: 'unplaced' }), /No open outcomes/);
});

test('a finished unplaced outcome stays as a done card while an open outcome waits on it, and leaves once nothing open does', () => {
  const u = { lane: 'unplaced' };
  const ts = waits => [
    O('U-2', 0, { ...u, stage: 'done' }), T('U-21', 'U-2', 'done', u),
    O('U-1', 1, { ...u, blockers: waits }), T('U-11', 'U-1', 'ready', u),
  ];
  const g = graphData(outcomes(ts(['U-2']), { now: 10 }), { now: 10, lanes, ws: 'unplaced' });
  const done = g.nodes.find(n => n.key === 'U-2');
  assert.equal(done?.stage, 'done', 'the waited-on outcome shows as a done card');
  assert.ok(g.links.some(l => l.source === 'o:U-2' && l.target === 'o:U-1'), 'with its line to the waiting outcome');
  const keys = graphData(outcomes(ts([]), { now: 10 }), { now: 10, lanes, ws: 'unplaced' }).nodes.filter(n => n.kind === 'outcome').map(n => n.key);
  assert.deepEqual(keys, ['U-1'], 'with no open wait on it, it leaves the unplaced workstream');
});

test('a cancelled outcome is drawn on no work stream and is never Reached, even when all its tickets are done', () => {
  const ts = [O('P-1', 0), T('P-11', 'P-1', 'ready'), T('C-11', 'C-1', 'done'), T('C-12', 'C-1', 'done')]; // C-1 is cancelled, in work stream os
  const outs = outcomes(ts, { now: 10, cancelled: new Set(['C-1']) });
  assert.deepEqual(outs.map(o => o.id), ['P-1'], 'no outcome, Reached or not, is made for it');
  for (const ws of ['os', null]) assert.deepEqual(graphData(outs, { now: 10, lanes, ws }).nodes.filter(n => n.kind === 'outcome').map(n => n.key), ['P-1']);
});
