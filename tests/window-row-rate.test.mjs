// A busy board sends a row for each job step. Each rebuild of the window's ticket lists on a 6,400-ticket board allocates tens of
// megabytes, so a rebuild for every few rows made a window with many jobs running allocate over 100 MB a second, and the page's memory
// climbed into gigabytes before the collector caught up. The rebuilds are spaced by the size of the board.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { load, applyHeld } from '../web/ctl/load.js';
import { S } from '../web/core/store.js';

test('rows arriving all through a second rebuild a 6,400-ticket board only a few times', { timeout: 120000 }, async () => {
  const keepAlive = setInterval(() => {}, 1000);
  const board = bigBoard();
  board.routes.version = { version: '1.0.0', api: '0.13.0' };
  globalThis.EventSource = class { constructor() { this.l = {}; } addEventListener() {} close() {} }; // a stream that stays open and quiet
  const b = await bootBig(board);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  try {
    await load(); await load(); // the second read holds the board whole
    const row = { ...board.tickets[7] };
    let rebuilds = 0, last = S.tickets;
    const watch = setInterval(() => { if (S.tickets !== last) { last = S.tickets; rebuilds++; } }, 5);
    for (let i = 0; i < 60; i++) { applyHeld({ ...row, updated: Date.now() + i }); await wait(50); } // 3 seconds of one row each 50 ms
    await wait(1700);
    clearInterval(watch);
    assert.ok(rebuilds >= 1, 'the rows reached the page');
    assert.ok(rebuilds <= 4, `${rebuilds} rebuilds of the board for 60 rows over 3 seconds`);
    assert.deepEqual(b.errors, []);
  } finally { delete globalThis.EventSource; b.stop(); clearInterval(keepAlive); }
});
