// The outcome card's wait wires ("Wires between cells"): a to-do cell held by a blocker is a dashed well, a wire runs
// from the blocker's cell to it, and its tip names each blocker by number, title and stage. The markup holds the list of wire ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes as engineOutcomes } from '../web/model/outcomes.js';
import { cardHtml } from '../web/card/view.js';
import { cardModel } from './helpers/ctx.mjs';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, parent, stage, extra = {}) => ticketRow(id, parent, stage, { title: `Title ${id}`, ...extra });
const byOf = ts => Object.fromEntries(engineOutcomes(ts, { now: 5, runs: ts.filter(t => t.stage === 'running').map(t => ({ ticket: t.id, state: 'running' })) }).map(o => [o.id, o]));
const card = (ts, id = 'P') => { const by = byOf(ts); return cardHtml(cardModel(by[id], by)); };
// The wire ends a card's markup holds, one block after another.
const wires = html => [...html.matchAll(/class="oc-wires"[^>]*data-wires="([^"]*)"/g)].flatMap(m => JSON.parse(m[1].replaceAll('&quot;', '"')));
const cellOf = (html, id) => html.match(new RegExp(`<a class="c [^"]*"[^>]*data-tk="${id}"[\\s\\S]*?</span></span></a>`))[0];
const P = T('P', null, 'running', { body: 'Done when\n- first line\n- second line\n' });

test('a cell held by a blocker in the same outcome is a dashed well with a wire from its blocker cell', () => {
  const html = card([P, T('a', 'P', 'running', { line: 1 }), T('b', 'P', 'ready', { line: 1, blockers: ['a'] }), T('f', 'P', 'ready', { line: 1 })]);
  assert.deepEqual(wires(html), [['a', 'b']]);
  assert.match(cellOf(html, 'b'), /class="c n oc-tk wait"/, 'the held cell looks held');
  assert.doesNotMatch(cellOf(html, 'f'), /\bwait\b/, 'a free to-do cell does not');
  assert.match(html, /class="oc-rows wired"/, 'the block makes room for its wires');
});

test('a wait across two Done-when lines draws a wire between the rows', () => {
  const html = card([P, T('a', 'P', 'running', { line: 1 }), T('c', 'P', 'ready', { line: 2, blockers: ['a'] })]);
  assert.deepEqual(wires(html), [['a', 'c']]);
  assert.ok(html.indexOf('data-tk="a"') < html.indexOf('Second line'), 'the blocker sits on the first line');
  assert.ok(html.indexOf('data-tk="c"') > html.indexOf('Second line'), 'the waiting cell on the second');
});

test('a ticket with two blockers gets a wire from each, and its tip names both', () => {
  const html = card([P, T('a', 'P', 'running', { line: 1 }), T('b', 'P', 'stopped', { line: 1, intent: 'failed' }), T('d', 'P', 'ready', { line: 2, blockers: ['a', 'b'] })]);
  assert.deepEqual(wires(html), [['a', 'd'], ['b', 'd']]);
  const tip = cellOf(html, 'd');
  assert.match(tip, /Waits for <b[^>]*>a<\/b><\/span><span class="bt">Title a<\/span><span class="cks"><span>Running/);
  assert.match(tip, /Waits for <b[^>]*>b<\/b><\/span><span class="bt">Title b<\/span><span class="cks"><span>Failed/);
  assert.doesNotMatch(tip, /Starts when/, 'each blocker is named once');
});

test('a ticket whose only wait is its outcome\'s is a queued ticket, not a blocked one: no well, no lead, no wait line', () => {
  const ts = [T('A', null, 'running', { body: 'Done when\n- a\n' }), T('a1', 'A', 'running', { line: 1 }),
    T('Q', null, 'ready', { body: 'Done when\n- q\n', blockers: ['a1'] }), T('q1', 'Q', 'ready', { line: 1 })];
  const html = card(ts, 'Q');
  assert.deepEqual(wires(html), [], 'no lead into it');
  assert.doesNotMatch(cellOf(html, 'q1'), /\bwait\b|data-waits/);
  assert.doesNotMatch(cellOf(html, 'q1'), /Its outcome waits/);
});

test('a ticket with a blocker of its own under a waiting outcome is still drawn as blocked', () => {
  const ts = [T('A', null, 'running', { body: 'Done when\n- a\n' }), T('a1', 'A', 'running', { line: 1 }),
    T('Q', null, 'ready', { body: 'Done when\n- q\n', blockers: ['a1'] }), T('q0', 'Q', 'running', { line: 1 }), T('q1', 'Q', 'ready', { line: 1, blockers: ['q0'] })];
  const html = card(ts, 'Q');
  assert.match(cellOf(html, 'q1'), /class="c n oc-tk wait"/);
  assert.match(cellOf(html, 'q1'), /Waits for <b[^>]*>q0<\/b>/);
});

test('the tip of a held cell names each blocker by number, title and stage; a blocker on another outcome too', () => {
  const ts = [T('A', null, 'running', { body: 'Done when\n- a\n' }), T('a1', 'A', 'ready', { line: 1, title: 'Make the parser' }),
    T('P', null, 'running', { body: 'Done when\n- one\n' }), T('r', 'P', 'running', { line: 1 }), T('w', 'P', 'ready', { line: 1, blockers: ['a1'] })];
  const html = card(ts);
  assert.match(cellOf(html, 'w'), /Waits for <b[^>]*>a1<\/b><\/span><span class="bt">Make the parser<\/span><span class="cks"><span>Not started/);
  assert.deepEqual(wires(html), [[null, 'w']]);
});

test('on a line with more than 5 open cells, a wire to a cell folded into +N goes into the +N cell', () => {
  const open = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6'].map(id => T(id, 'P', 'ready', { line: 1 }));
  const html = card([P, T('a', 'P', 'running', { line: 1 }), ...open, T('z', 'P', 'ready', { line: 1, blockers: ['a'] })]);
  assert.deepEqual(wires(html), [['a', '+0']]);
  assert.match(html, /class="oc-tk more" data-more="0"/, 'the +N cell carries the hook the wire ends on');
});

test('a done blocker holds nothing: no wire, no dashed well', () => {
  const html = card([P, T('a', 'P', 'done', { line: 1 }), T('b', 'P', 'ready', { line: 1, blockers: ['a'] })]);
  assert.deepEqual(wires(html), []);
  assert.doesNotMatch(html, /oc-tk wait|oc-wires|wired/);
});

test('a held cell carries the numbers of every cell it waits on, so its hover can light them', () => {
  const html = card([P, T('a', 'P', 'running', { line: 1 }), T('b', 'P', 'stopped', { line: 1, intent: 'failed' }), T('d', 'P', 'ready', { line: 2, blockers: ['a', 'b'] })]);
  assert.match(cellOf(html, 'd'), /data-waits="a b"/);
  assert.doesNotMatch(cellOf(html, 'a'), /data-waits/, 'a running cell waits on nothing');
});
