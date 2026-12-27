// The window's memory under live updates: a board of 6,400 tickets with their text, 8 jobs running, rows arriving and full reads running.
// The page must not build a text of the whole board for each read (the cause of the window growing past 3 GB), and what it holds after
// a collection stays flat however many updates came. DRAW_TABLE=1 prints the table of the run.
import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vmod from 'node:vm';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { S } from '../web/core/store.js';
import { applyHeld, load } from '../web/ctl/load.js';

v8.setFlagsFromString('--expose-gc');
const gc = vmod.runInNewContext('gc');
const heapMb = () => { gc(); gc(); return process.memoryUsage().heapUsed / 1048576; };
const TEXT = '\nA line of the ticket text, as a closed ticket keeps it.'.repeat(80); // about 4 KB for each ticket

test('live updates on 6,400 tickets with 8 jobs build no text of the board and hold flat memory', { timeout: 180000 }, async () => {
  const board = bigBoard();
  for (const t of board.tickets) t.body += TEXT;
  const running = board.tickets.filter(t => t.stage === 'running').slice(0, 8);
  board.routes.runs = running.map((t, i) => ({ id: `r${i}`, ticket: t.id, state: 'running', started: Date.now() - 3e5, job: 'build' }));
  const b = await bootBig(board);
  const real = JSON.stringify; let chars = 0, counting = false;
  JSON.stringify = function (...a) { const r = real.apply(this, a); if (counting && typeof r === 'string') chars += r.length; return r; };
  try {
    S.engine = { ...(S.engine ?? {}), api: '99.0.0' };
    await b.go('#/learning'); await b.go('#/');
    const rows = [];
    let sent = 0;
    const cycle = async () => {
      for (let i = 0; i < 20; i++, sent++) { const t = board.tickets[(sent * 7) % board.tickets.length]; applyHeld({ ...t, rank: 60 + (sent % 30), updated: t.updated + sent + 1 }); }
      await load();
      await b.go(sent % 2 ? '#/graph' : '#/needs');
    };
    for (let i = 0; i < 4; i++) await cycle(); // warm up: the first reads fill the caches
    const base = heapMb();
    counting = true;
    for (let i = 0; i < 24; i++) { await cycle(); if (i % 8 === 7) rows.push({ cycles: i + 1, mb: heapMb() }); }
    counting = false;
    const perCycle = chars / 24 / 1048576, boardMb = board.tickets.reduce((n, t) => n + t.body.length, 0) / 1048576;
    if (process.env.DRAW_TABLE) console.log(`board ${boardMb.toFixed(1)} MB of text, ${running.length} jobs\ncycles  held MB (base ${base.toFixed(0)})\n${rows.map(r => `${String(r.cycles).padStart(6)}  ${r.mb.toFixed(0).padStart(6)}`).join('\n')}\ntext built per read: ${perCycle.toFixed(2)} MB`);
    assert.ok(perCycle < boardMb / 10, `${perCycle.toFixed(1)} MB of text built for each read of a ${boardMb.toFixed(1)} MB board`);
    assert.ok(rows.at(-1).mb - base < 25, `memory held grew from ${base.toFixed(0)} to ${rows.at(-1).mb.toFixed(0)} MB`);
    assert.ok(rows.at(-1).mb - rows[0].mb < 10, `still growing: ${rows.map(r => r.mb.toFixed(0)).join(', ')} MB`);
  } finally { JSON.stringify = real; b.stop(); }
});
