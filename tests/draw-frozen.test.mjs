// A page click with the engine frozen (no read ever answers) still draws within 100 ms and writes one draw row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { clicked, heldRows, clearRows } from '../web/core/times.js';

test('a page click with the engine frozen draws within 100 ms and writes one draw row', { timeout: 60000 }, async () => {
  const b = await bootBig(bigBoard(), { frozen: true });
  try {
    clearRows();
    const rows = [];
    for (const hash of ['#/graph', '#/setup', '#/learning']) {
      clicked();
      const ms = await b.go(hash);
      assert.ok(ms < 100, `${hash} took ${ms.toFixed(0)} ms`);
      rows.push(...heldRows().filter(r => r.kind === 'draw').slice(rows.length));
    }
    assert.equal(rows.length, 3, 'one draw row for each click');
    assert.ok(rows.every(r => r.ms < 100 && r.ok), JSON.stringify(rows));
  } finally { b.stop(); }
});
