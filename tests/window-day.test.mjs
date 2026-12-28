// A simulated day on a board of 6,400 tickets: pages are cycled, tickets are read fresh and step texts rotate. What the window
// holds for reads that are past their window stays flat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshen, heldFresh, forgetFresh } from '../web/ctl/fresh.js';
import { flipCheck, heldSeen } from '../web/card/steps.js';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { load } from '../web/ctl/load.js';

test('a day of fresh reads keeps no key past the dedupe window', { timeout: 300000 }, async () => {
  const keep = setInterval(() => {}, 1000), board = bigBoard(), b = await bootBig(board);
  forgetFresh();
  let t = Date.now();
  try {
    for (let h = 0; h < 24 * 6; h++) {
      const ids = board.tickets.slice(h * 12, h * 12 + 12).map(x => x.id);
      t += 5000; await freshen(ids, { force: true, now: () => t });
      if (h % 12 === 0) { await load(); await b.go(['#/', '#/graph', '#/needs'][(h / 12) % 3]); }
    }
    b.dom.flushFrames(3); await new Promise(r => setTimeout(r, 50)); b.dom.flushFrames(3);
    assert.ok(heldFresh() <= 2, `${heldFresh()} fresh keys held after a day`);
  } finally { b.stop(); clearInterval(keep); }
});

test('step texts of cards that left the page do not pile up', () => {
  const sp = i => ({ closest: s => (s === '.oc-tk' ? { dataset: { tk: `T-${i}` } } : null), textContent: `step ${i}`, classList: { add() {}, remove() {} }, offsetWidth: 0 });
  for (let i = 0; i < 6000; i++) flipCheck({ querySelectorAll: () => [sp(i)] });
  assert.ok(heldSeen() <= 2001, `${heldSeen()} step texts held`);
});
