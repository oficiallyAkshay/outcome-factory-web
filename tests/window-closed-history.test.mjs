// The window keeps the history of a closed outcome small: a board with hundreds of closed outcomes read every one of them whole and held every
// word of every entry for good. Now an outcome nobody has open keeps its entries' kind, time and key (what the page counts) and not their words;
// opening it reads it whole again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { load } from '../web/ctl/load.js';
import { S } from '../web/core/store.js';

const words = d => (d?.entries ?? []).reduce((n, e) => n + JSON.stringify(e.body ?? '').length, 0);

test('closed outcomes nobody opened hold their entries without the words, and open whole again', { timeout: 120000 }, async () => {
  const keepAlive = setInterval(() => {}, 1000);
  const board = bigBoard();
  const outs = board.tickets.filter(t => t.job === 'outcome');
  outs.forEach((t, i) => {
    Object.assign(t, { stage: 'done', short: true });
    t.entries = [
      { kind: 'stage', at: 10, key: `s:${i}`, body: { stage: 'done', text: 'Moved. '.repeat(300) } },
      { kind: 'note', at: 20, key: `n:${i}`, body: { text: 'A long note. '.repeat(400) } },
    ];
  });
  const b = await bootBig(board);
  try {
    await load(); b.dom.flushFrames(3);
    const shut = outs.map(t => S.detail[t.id]).filter(Boolean);
    assert.ok(shut.length >= outs.length - 1, `${shut.length} closed outcomes read`);
    const held = shut.reduce((n, d) => n + words(d), 0);
    assert.ok(held < outs.length * 100, `closed outcomes hold ${held} bytes of entry words`);
    const e = shut[0].entries;
    assert.deepEqual(e.map(x => [x.kind, x.at]), [['stage', 10], ['note', 20]]);
    assert.equal(e[0].body.stage, 'done');
    // Opening one reads it whole again.
    const id = outs[3].id;
    b.dom.window.location.hash = `#/ticket/${id}`; b.dom.window.dispatchEvent(new b.dom.window.Event('hashchange'));
    await load(); b.dom.flushFrames(3);
    assert.ok(words(S.detail[id]) > 5000, 'the opened outcome holds its whole history');
    assert.deepEqual(b.errors, []);
  } finally { b.stop(); clearInterval(keepAlive); }
});
