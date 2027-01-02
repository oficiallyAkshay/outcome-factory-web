// A click that draws nothing (a press on a control that changes no page) must not hold its timer open: a later move of the address
// draws within 100 ms and writes one draw row timed from its own start, never from the idle click.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { clicked, heldRows, clearRows, configureTimes } from '../web/core/times.js';
import { TIMES_CLICK_IDLE_MS } from '../web/core/timing.js';

test('an idle click does not time a later page draw', { timeout: 60000 }, async () => {
  const b = await bootBig(bigBoard());
  try {
    // The test owns the clock and the idle timer: no real wait, so a busy machine cannot change what is timed.
    let t = 1000; const idle = [];
    configureTimes({ now: () => t, after: (f, ms) => { if (ms === TIMES_CLICK_IDLE_MS) idle.push(f); else setTimeout(f, ms).unref?.(); return { unref() {} }; } });
    clearRows();
    clicked(); // a click that changes nothing
    t += 150; // the page sat idle for 150 ms
    while (idle.length) idle.shift()(); // the idle look fires (twice: it re-arms once), so the click drops
    await b.go('#/setup');
    const rows = heldRows().filter(r => r.kind === 'draw');
    assert.equal(rows.length, 1, JSON.stringify(rows));
    assert.ok(rows[0].ms < 100 && rows[0].ok && rows[0].jobs >= 4, JSON.stringify(rows));
  } finally { b.stop(); }
});
