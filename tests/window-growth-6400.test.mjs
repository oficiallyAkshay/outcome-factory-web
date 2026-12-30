// The window's page memory stays flat after the first full load on a made-up board of 6,400 tickets:
// the pages are visited again and again while rows arrive, and the held heap after the first round is the base.
import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { S } from '../web/core/store.js';
import { applyHeld } from '../web/ctl/load.js';

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
const heldMb = () => { gc(); gc(); return process.memoryUsage().heapUsed / 1048576; };
const HASHES = ['#/', '#/graph', '#/needs', '#/outcomes/OF-1', '#/ticket/OF-5', '#/outcomes/OF-1/activity', '#/setup', '#/learning'];

test('visiting every page again and again with rows arriving does not grow held memory after the first load', { timeout: 170000 }, async () => {
  const keepAlive = setInterval(() => {}, 1000);
  const board = bigBoard();
  board.tickets.forEach((t, i) => { t.body = `${'Some words of the ticket text. '.repeat(100)}${i}`; });
  const b = await bootBig(board);
  try {
    S.engine = { ...(S.engine ?? {}), api: '99.0.0' };
    let sent = 0;
    const round = async () => {
      for (const h of HASHES) {
        for (let i = 0; i < 10; i++, sent++) { const t = board.tickets[(sent * 7) % board.tickets.length]; applyHeld({ ...t, rank: 60 + (sent % 30), updated: t.updated + sent + 1 }); }
        await b.go(h); b.dom.flushFrames(3);
      }
    };
    await round(); await round();
    const base = heldMb();
    const samples = [];
    for (let r = 0; r < 12; r++) { await round(); samples.push(heldMb() - base); }
    if (process.env.GROWTH_TABLE) console.log(samples.map((s, i) => `round ${i + 3}: ${s.toFixed(1)} MB`).join('\n'));
    assert.ok(samples[samples.length - 1] < 4, `held memory grew ${samples[samples.length - 1].toFixed(1)} MB over 12 rounds`);
    assert.deepEqual(b.errors.filter(e => !/localstorage-file/.test(e)), []);
  } finally { b.stop(); clearInterval(keepAlive); }
});
