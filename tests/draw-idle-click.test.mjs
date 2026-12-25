// A click that draws nothing (a press on a control that changes no page) must not hold its timer open: a later move of the address
// draws within 100 ms and writes one draw row timed from its own start, never from the idle click.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { clicked, heldRows, clearRows } from '../web/core/times.js';

test('an idle click does not time a later page draw', { timeout: 60000 }, async () => {
  const b = await bootBig(bigBoard());
  try {
    clearRows();
    clicked(); // a click that changes nothing
    for (const t0 = performance.now(); performance.now() - t0 < 150;) await new Promise(r => setImmediate(r));
    await b.go('#/setup');
    const rows = heldRows().filter(r => r.kind === 'draw');
    assert.equal(rows.length, 1, JSON.stringify(rows));
    assert.ok(rows[0].ms < 100 && rows[0].ok && rows[0].jobs >= 4, JSON.stringify(rows));
  } finally { b.stop(); }
});
