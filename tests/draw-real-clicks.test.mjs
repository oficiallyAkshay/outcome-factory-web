// Real clicks on the page's own controls, on a big board with 4 or more jobs running: each click that changes the page writes one draw
// row (its time is pinned by draw-6400.test.mjs, never here: a clock in a loop of clicks only flakes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { heldRows, clearRows } from '../web/core/times.js';

const PAGES = ['#/', '#/graph', '#/needs', '#/outcomes/OF-1', '#/ticket/OF-5', '#/setup'];
test('each click that changes the page writes one draw row, with 4 or more jobs', { timeout: 300000 }, async () => {
  const b = await bootBig(bigBoard());
  try {
    const doc = b.dom.document, out = []; let clicks = 0;
    const spin = async () => { for (let k = 0; k < 14; k++) { await new Promise(r => setImmediate(r)); for (const t0 = performance.now(); performance.now() - t0 < 5;) await new Promise(r => setImmediate(r)); b.dom.flushFrames(3); } };
    for (const page of PAGES) {
      await b.go(page); await spin();
      const keys = [...doc.querySelectorAll('[data-act]')].map(e => e.dataset.act).filter((a, i, l) => l.indexOf(a) === i && !/chat/.test(a)).slice(0, 12);
      for (const act of keys) {
        const el = [...doc.querySelectorAll('[data-act]')].find(e => e.dataset.act === act); if (!el) continue;
        clearRows(); const h0 = b.html(), r0 = location.hash;
        el.dispatchEvent(new b.dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
        await spin(); clicks++;
        const d = heldRows().filter(r => r.kind === 'draw');
        if (b.html() !== h0 || location.hash !== r0) out.push({ page, act, n: d.length, ms: d.map(r => r.ms), jobs: d.map(r => r.jobs) });
        if (location.hash !== page) { await b.go(page); await spin(); }
      }
    }
    assert.ok(clicks >= 30 && out.length >= 10, `${clicks} clicks, ${out.length} changed the page`);
    const bad = out.filter(o => o.n !== 1 || o.jobs.some(j => j < 4));
    assert.deepEqual(bad, [], 'each click that changes a page writes one draw row: ' + JSON.stringify(bad));
  } finally { b.stop(); }
});
