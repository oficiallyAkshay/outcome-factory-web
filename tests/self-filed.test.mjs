// The Home figure for work the factory filed itself while judging: only fixes filed by an outcome's review or a proof check, last 7 days.
import test from 'node:test';
import assert from 'node:assert/strict';
import { selfFiled } from '../web/model/self-filed.js';
import { HOURS } from '../web/model/home-plan.js';
import { homeHtml } from '../web/views/home.js';
import { ticketRow } from './helpers/rows.mjs';

const now = Date.UTC(2026, 11, 20, 12), H = 36e5;
const runs = [['r1', now - 5 * H, now - 4 * H, 'O-1', 'review'], ['r2', now - 3 * H, now - 2 * H, 'O-1', 'proof-check'], ['r3', now - 9 * 24 * H, now - 9 * 24 * H + H, 'O-1', 'review']].map(([, s, e, t, j]) => [s, e, t, j]);
const fix = (id, at, o = {}) => ticketRow(id, 'O-1', 'todo', { created: at, roles: ['engine'], job: 'build', title: 'Fix a line', body: 'A line fails.', ...o });

test('self-filed counts reviews and proof checks apart, and the two parts add up', () => {
  const tickets = [fix('A', now - 4.5 * H), fix('B', now - 2.5 * H), fix('C', now - 2.4 * H, { stage: 'done' })];
  const f = selfFiled(tickets, runs, now);
  assert.equal(f.n, 3);
  assert.ok(Math.abs(f.review - HOURS.build) < 1e-9);
  assert.ok(Math.abs(f.proof - 2 * HOURS.build) < 1e-9);
  assert.ok(Math.abs(f.open - 2 * HOURS.build) < 1e-9, 'the done one is not open');
});

test('self-filed leaves out a build left-undone part, a build finding, a revert, a ticket 8 days old, a cancelled one and one with no engine role', () => {
  const tickets = [
    fix('U', now - 4.5 * H, { title: 'Build what OSS-1 left undone' }),
    fix('F', now - 4.5 * H, { body: 'Found by OSS-9\nA fault.' }),
    fix('R', now - 4.5 * H, { title: 'Revert: a change' }),
    fix('O', now - 8 * 24 * H + 1000, { created: now - 8 * 24 * H }),
    fix('X', now - 4.5 * H, { intent: 'cancelled' }),
    fix('P', now - 4.5 * H, { roles: [] }),
    fix('N', now - 7 * H), // made while no review or proof check ran
  ];
  assert.deepEqual(selfFiled(tickets, runs, now), { review: 0, proof: 0, open: 0, n: 0, hours: 168 });
});

test('the figure shows the two parts and a hover with the tickets and the open hours', () => {
  const D = { streams: [], places: [], hours: 3, work: 2, add: 1, asks: 0, paused: false, self: { review: 0.34, proof: 0.68, open: 0.34, n: 3, hours: 168 }, demo: true };
  const html = homeHtml(D, { now });
  assert.match(html, /1 h<\/b><span>agent-hours filed while judging/);
  assert.match(html, /0\.3 h<\/b> Done-when • <b>0\.7 h<\/b> proofs/);
  assert.match(html, /title="Over the last 7 days: 3 fix tickets[^"]*0\.3 h of it is still open/);
  assert.doesNotMatch(homeHtml({ ...D, self: { review: 0, proof: 0, open: 0, n: 0, hours: 168 } }, { now }), /filed while judging/);
});
