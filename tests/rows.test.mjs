import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ticketRow } from './helpers/rows.mjs';

const live = JSON.parse(readFileSync(new URL('./fixtures/window-board.json', import.meta.url), 'utf8')).tickets;

test('the base ticket row only has fields a live row has, with the same types', () => {
  const row = ticketRow('X-1', null, 'ready');
  for (const [k, v] of Object.entries(row)) {
    assert.ok(live.every(t => k in t), `live rows hold ${k}`);
    assert.equal(typeof v, typeof live[0][k] === 'object' && live[0][k] === null ? typeof v : typeof live[0][k], `${k} has the live type`);
  }
  assert.equal(row.intent, 'open', 'a base row names its intent');
});

test('extra fields override the base row', () => {
  assert.deepEqual(ticketRow('X-2', 'X-1', 'done', { intent: 'closed', title: 't' }), { id: 'X-2', parent: 'X-1', stage: 'done', title: 't', body: '', intent: 'closed', updated: 1 });
});
