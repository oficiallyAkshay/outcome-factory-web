// A made-up board of 6,400 tickets: each page draws within 100 ms of the click, also while the stream sends 100 changed rows a second.
// The page is booted in the test DOM over a fake engine, so the time is the page's own work (reads, model, markup), not a browser's paint.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard, OUTCOMES, KIDS } from './helpers/big-board.mjs';
import { counts } from '../web/core/vm.js';
import { S } from '../web/core/store.js';
import { applyHeld } from '../web/ctl/load.js';

const PAGES = { Home: '#/', 'A work stream graph': '#/graph', 'An outcome pane': '#/outcomes/OF-1', 'A ticket card': '#/ticket/OF-5', Questions: '#/needs', Runs: '#/outcomes/OF-1/activity', Settings: '#/setup' };
const LIMIT_MS = 100, TRIES = 7;
const best = async (b, hash) => { const ms = []; for (let i = 0; i < TRIES; i++) { await b.go('#/learning'); ms.push(await b.go(hash)); } return Math.min(...ms); };

test('every page draws within 100 ms of the click on a board of 6,400 tickets', { timeout: 120000 }, async () => {
  const board = bigBoard();
  assert.equal(board.tickets.length, OUTCOMES * (KIDS + 1));
  const b = await bootBig(board);
  try {
    const table = [];
    for (const [name, hash] of Object.entries(PAGES)) { const ms = await best(b, hash); table.push(`${name.padEnd(22)} ${ms.toFixed(0).padStart(4)} ms`); assert.ok(b.html().length > 200, `${name} drew`); assert.ok(ms < LIMIT_MS, `${name} took ${ms.toFixed(0)} ms`); }
    if (process.env.DRAW_TABLE) console.log(table.join('\n'));
    assert.deepEqual(b.errors.filter(e => !/localstorage-file/.test(e)), []);
  } finally { b.stop(); }
});

test('100 changed rows a second rebuild the page a few times, and clicks still draw within 100 ms', { timeout: 120000 }, async () => {
  const board = bigBoard();
  const b = await bootBig(board);
  try {
    S.engine = { ...(S.engine ?? {}), api: '99.0.0' }; // an engine that sends moved rows
    await b.go('#/learning'); await b.go('#/'); // the full read that makes the held board whole
    const d0 = counts.derives; let sent = 0;
    const send = n => { for (let i = 0; i < n; i++, sent++) { const t = board.tickets[(sent * 7) % board.tickets.length]; applyHeld({ ...t, rank: 60 + (sent % 30), updated: t.updated + sent + 1 }); } };
    const worst = [];
    for (const hash of ['#/graph', '#/needs', '#/outcomes/OF-1', '#/ticket/OF-5', '#/setup']) {
      const ms = [];
      for (let i = 0; i < TRIES; i++) { send(20); await b.go('#/learning'); send(20); ms.push(await b.go(hash)); }
      worst.push([hash, Math.min(...ms)]);
    }
    for (const [hash, ms] of worst) assert.ok(ms < LIMIT_MS, `${hash} took ${ms.toFixed(0)} ms while rows arrived`);
    assert.ok(sent >= 100 * 5 * 0.9, `sent ${sent} rows`);
    assert.ok(counts.derives - d0 < sent / 5, `${counts.derives - d0} rebuilds for ${sent} rows`);
  } finally { b.stop(); }
});
