import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';
import { ticketRow as T } from './helpers/rows.mjs';

const build = (body, kidLine) => {
  const by = Object.fromEntries(outcomes([T('P', null, 'running', { body }), T('C', 'P', 'running', { ...(kidLine ? { line: kidLine } : {}), body: 'Done when\n- sub\n' }), T('c1', 'C', 'ready')], { now: 5 }).map(o => [o.id, o]));
  return cardModel(by.P, by);
};

test('an outcome with 3 lines and 1 child outcome lists all 3 lines and the child, in line order', () => {
  const m = build('Done when\n- one\n- two\n- three\n', 2);
  assert.deepEqual(m.lines.map(l => l.n), [1, 2, 3]);
  assert.deepEqual(m.lines.map(l => l.kidRows ?? []), [[], ['C'], []]);
  assert.deepEqual(m.kids.map(k => k.id), ['C']);
});

test('a child that serves no line adds no row: the card draws it in its own block', () => {
  const m = build('Done when\n- one\n- two\n- three\n');
  assert.deepEqual(m.lines.map(l => l.n), [1, 2, 3]);
  assert.deepEqual(m.kids.map(k => k.id), ['C']);
});

test('a child and a ticket that serve no line show one "Not tied to a line" row, with the ticket on it', () => {
  const by = Object.fromEntries(outcomes([T('P', null, 'running', { body: 'Done when\n- one\n' }), T('C', 'P', 'running', { body: 'Done when\n- sub\n' }), T('c1', 'C', 'ready'), T('t1', 'P', 'done')], { now: 5 }).map(o => [o.id, o]));
  const m = cardModel(by.P, by), html = cardHtml(m);
  assert.deepEqual(m.lines.filter(l => l.loose).map(l => l.cells.map(c => c.id)), [['t1']]);
  assert.equal(html.match(/Not tied to a line/g).length, 1);
});

test('an outcome with child outcomes and no lines still lists the children', () => {
  const m = build('no lines here');
  assert.deepEqual(m.kids.map(k => k.id), ['C']);
  assert.deepEqual(m.lines, []);
});

test('a ticket tied by its line sits on that line beside a child outcome, and an untied one stays in the last row', () => {
  const by = Object.fromEntries(outcomes([
    T('P', null, 'running', { body: 'Done when\n- one\n- two, by TK-3\n' }), T('C', 'P', 'running', { line: 2, body: 'Done when\n- sub\n' }), T('c1', 'C', 'ready'),
    T('TK-1', 'P', 'done', { line: 1 }), T('TK-2', 'P', 'done', { line: 1 }), T('TK-3', 'P', 'done'), T('TK-4', 'P', 'done'),
  ], { now: 5 }).map(o => [o.id, o]));
  const m = cardModel(by.P, by), ids = l => l.cells.map(c => c.id);
  assert.deepEqual(m.lines.map(ids), [['TK-1', 'TK-2'], ['TK-3'], ['TK-4']], 'a line served by a child outcome still takes the ticket it names');
  assert.deepEqual(m.lines[1].kidRows, ['C']);
  assert.equal(m.lines[2].text, 'Not tied to a line');
});
