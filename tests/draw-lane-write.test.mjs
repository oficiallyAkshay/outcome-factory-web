// A slot count written on Home draws its first frame from what the window holds: the run order of the whole board and the
// slot answer are not built again for a write that moves neither (the lane ids and the words of every lane stay), and the click still
// writes its one draw row, with 4 or more jobs running.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { counts, viewModel } from '../web/core/vm.js';
import { S } from '../web/core/store.js';
import { heldRows, clearRows } from '../web/core/times.js';

test('a slot click keeps the run order and the slot answer, and writes one draw row', { timeout: 120000 }, async () => {
  const b = await bootBig(bigBoard());
  try {
    const doc = b.dom.document;
    const spin = async () => { for (let k = 0; k < 14; k++) { await new Promise(r => setImmediate(r)); b.dom.flushFrames(3); } };
    await b.go('#/'); await spin();
    const was = viewModel(), cfg0 = S.laneCfg;
    const el = [...doc.querySelectorAll('[data-act]')].find(e => /^lslot:main:3/.test(e.dataset.act));
    assert.ok(el, 'Home holds a slot stepper');
    const o0 = counts.orders; clearRows();
    el.dispatchEvent(new b.dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    b.dom.flushFrames(2);
    const now = viewModel();
    assert.notEqual(S.laneCfg, cfg0, 'the new count is in the lanes');
    assert.equal(counts.orders - o0, 0, 'the run order is not built again');
    assert.equal(now.ctx.slotWait, was.ctx.slotWait, 'the slot answer is the same while it says the same words');
    await spin();
    assert.equal(heldRows().filter(r => r.kind === 'draw').length, 1, 'one draw row for the click');
  } finally { b.stop(); }
});
