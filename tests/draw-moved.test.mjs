// A move of the address with no click (Back, Forward) with the engine frozen still draws within 100 ms and writes one draw row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { heldRows, clearRows } from '../web/core/times.js';

test('a move of the address with no click draws within 100 ms and writes one draw row', { timeout: 60000 }, async () => {
  const b = await bootBig(bigBoard(), { frozen: true });
  try {
    clearRows();
    const ms = await b.go('#/setup');
    assert.ok(ms < 100, `took ${ms.toFixed(0)} ms`);
    const rows = heldRows().filter(r => r.kind === 'draw');
    assert.equal(rows.length, 1, JSON.stringify(rows));
    assert.ok(rows[0].ms < 100 && rows[0].ok, JSON.stringify(rows));
  } finally { b.stop(); }
});
