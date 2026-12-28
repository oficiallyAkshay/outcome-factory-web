// With no read finished (the engine holds every answer), each page the window opens by click draws its first full frame from held data
// and writes one draw row; a part that still needs a read shows its place, and fills in when the read ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { clicked, heldRows, clearRows } from '../web/core/times.js';

const HELD = ['#/', '#/graph', '#/needs', '#/outcomes/OF-1', '#/ticket/OF-5', '#/outcomes/OF-1/activity', '#/setup'];
const spin = async b => { for (let i = 0; i < 20; i++) { await new Promise(r => setImmediate(r)); b.dom.flushFrames(3); } };

test('the first frame of each page draws with no read finished, and a part that needs a read fills in later', { timeout: 120000 }, async () => {
  const b = await bootBig(bigBoard());
  try {
    for (const h of HELD) await b.go(h);
    b.freeze(); clearRows();
    for (const hash of HELD) {
      clicked();
      const ms = await b.go(hash);
      // The graph with no read answered draws its own placeholders, marked busy, never an empty canvas (graph-opens-real.test.mjs).
      const busy = hash === '#/graph' ? /gskel/.test(b.html()) : !/aria-busy/.test(b.html().replace(/<div class="gskel"[^>]*>/, '')); // a graph kept in the page holds its own placeholders
      assert.ok(b.html().length > 1000 && busy, `${hash} drew a full first frame with no read answered`);
      assert.ok(ms < 100, `${hash} took ${ms.toFixed(0)} ms`);
    }
    clicked(); await b.go('#/learning');
    const place = b.html();
    assert.match(place, /skel/, 'a part that must be read shows its place at the first frame');
    const rows = heldRows().filter(r => r.kind === 'draw');
    assert.equal(rows.length, HELD.length + 1, 'one draw row for each click');
    assert.ok(rows.every(r => r.ms < 100 && r.ok), JSON.stringify(rows));
    b.release(); await spin(b);
    assert.notEqual(b.html(), place, 'the place filled in when the read ended');
    assert.doesNotMatch(b.html(), /skel/);
  } finally { b.stop(); }
});
