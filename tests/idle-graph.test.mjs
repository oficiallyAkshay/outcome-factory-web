// An idle graph is never rebuilt: the signature drawGraph compares is the same at two clocks over the same engine data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';
import { graphCardHtml } from '../web/graph/render.js';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, parent, stage, extra = {}) => ticketRow(id, parent, stage, { title: `Ticket ${id}`, ...extra });
const T0 = Date.UTC(2026, 11, 9, 12, 0, 0);
const min = n => T0 - n * 60000;
// Real-shaped, neutral data: an outcome with running, waiting, stopped and ready tickets and one live run each.
const tickets = [
  T('O-1', null, 'running', { body: 'Done when\n- first\n- second\n' }),
  T('O-1a', 'O-1', 'running', { line: 1, updated: min(3), now: { label: 'Build', act: 'Editing a file' } }),
  T('O-1b', 'O-1', 'waiting', { line: 1, updated: min(20) }),
  T('O-1c', 'O-1', 'stopped', { line: 2, updated: min(40), intent: 'failed' }),
  T('O-1d', 'O-1', 'ready', { line: 2, blockers: ['O-1a'] }),
  T('O-2', null, 'running', { body: 'Done when\n- one\n' }),
  T('O-2a', 'O-2', 'running', { line: 1, updated: min(65) }),
];
const runs = [{ ticket: 'O-1a', state: 'running', started: min(7) }, { ticket: 'O-2a', state: 'running', started: min(61) }];

const sigAt = (now, opts = {}) => {
  const outs = outcomes(tickets, { now, runs });
  const g = graphData(outs, { now, ctx: { asking: null, reading: new Map(), paused: false }, ...opts });
  const inner = g.nodes.map(n => graphCardHtml(n, !!g.frames)).join('');
  return { raw: inner, sig: JSON.stringify([inner, g.links, g.frames, g.columns, g.streams]) };
};

for (const [name, opts] of [['all outcomes', {}], ['one outcome', { focus: 'O-1' }], ['nested', { nest: true }]]) {
  test(`${name}: the graph signature is the same 60 s later with the same data`, () => {
    const a = sigAt(T0 + 5000, opts), b = sigAt(T0 + 65000, opts), c = sigAt(T0 + 3600 * 1000, opts);
    assert.equal(b.sig, a.sig);
    assert.equal(c.sig, a.sig, 'an hour later too');
  });
}

test('a real change still changes the signature', () => {
  const a = sigAt(T0), outs = outcomes(tickets.map(t => (t.id === 'O-1b' ? { ...t, stage: 'done' } : t)), { now: T0, runs });
  const g = graphData(outs, { now: T0, ctx: { asking: null, reading: new Map(), paused: false } });
  assert.notEqual(JSON.stringify([g.nodes.map(n => graphCardHtml(n)).join(''), g.links]), JSON.stringify([a.raw, JSON.parse(a.sig)[1]]));
});

test('a running card holds its start and a mode, never its minutes', () => {
  const html = sigAt(T0, { focus: 'O-1' }).raw;
  assert.match(html, /<span class="sw">Running <span class="tm" data-since="\d+" data-mode="dur"><\/span><\/span>/);
  assert.doesNotMatch(html, /Running \d+ min/);
});
