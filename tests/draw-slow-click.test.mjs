// A click whose own work outlasts the idle wait, and whose page change comes a moment later with no address change (a busy window,
// 4 or more jobs), still writes one draw row for the page it draws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { clicked, heldRows, clearRows } from '../web/core/times.js';
import { S, invalidate } from '../web/core/store.js';

test('a click busy for longer than the idle wait still writes its draw row', { timeout: 60000 }, async () => {
  const b = await bootBig(bigBoard());
  try {
    clearRows();
    clicked();
    for (const t0 = performance.now(); performance.now() - t0 < 80;); // the click's own work
    for (const t0 = performance.now(); performance.now() - t0 < 5;) await new Promise(r => setImmediate(r)); // the first idle look falls due here
    S.gmsg = 'moved'; invalidate(); // the page changes now
    for (let i = 0; i < 6; i++) { await new Promise(r => setImmediate(r)); b.dom.flushFrames(3); }
    const rows = heldRows().filter(r => r.kind === 'draw');
    assert.equal(rows.length, 1, JSON.stringify(rows));
    assert.ok(rows[0].ok && rows[0].jobs >= 4, JSON.stringify(rows));
  } finally { S.gmsg = null; b.stop(); }
});
