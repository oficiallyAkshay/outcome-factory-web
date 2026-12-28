// What the window holds does not grow with the hours it stays open: a board of 6,400 tickets, 8 jobs that start and end, rows that move,
// steps that wait on a check, and the pages visited. And a card picture far from the canvas is not held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { load, noteStep } from '../web/ctl/load.js';
import { S } from '../web/core/store.js';
import { syncPictures } from '../web/graph/pics.js';

test('held per-ticket data stays flat over hours with 6,400 tickets and 8 jobs', { timeout: 300000 }, async () => {
  const keep = setInterval(() => {}, 1000), board = bigBoard(), b = await bootBig(board);
  const pages = ['#/', '#/graph', '#/needs'], count = () => ({ waitWhy: Object.keys(S.waitWhy).length, why: Object.keys(S.why).length, detail: Object.keys(S.detail).length, runs: S.runs.length, hist: S.meterHist.length });
  let n = 0; const at = {};
  try {
    for (let hour = 0; hour < 60; hour++) {
      const pool = board.tickets.filter(t => t.stage === 'ready' || t.stage === 'running').slice(hour * 8, hour * 8 + 8);
      board.routes.runs = pool.map(t => ({ id: `n${n++}`, ticket: t.id, state: 'running', started: Date.now(), job: 'build' }));
      for (const t of pool) { t.updated = Date.now() + hour; noteStep({ run: `${t.id}#1`, state: 'waiting', id: 'build/merge', output: { error: 'x' } }); }
      await load(); b.dom.flushFrames(3);
      for (const t of pool) t.stage = 'done'; // the job ends: the ticket no longer waits on anything
      await load(); b.dom.flushFrames(3);
      if (hour % 6 === 0) await b.go(pages[(hour / 6) % pages.length]);
      if (hour === 19 || hour === 59) at[hour] = count();
    }
    assert.ok(at[59].waitWhy <= at[19].waitWhy + 8, `waitWhy grew from ${at[19].waitWhy} to ${at[59].waitWhy}`);
    assert.ok(at[59].why <= at[19].why + 8, `why grew from ${at[19].why} to ${at[59].why}`);
    assert.ok(at[59].detail <= at[19].detail + 8, `detail grew from ${at[19].detail} to ${at[59].detail}`);
    assert.ok(at[59].runs <= 500);
  } finally { b.stop(); clearInterval(keep); }
});

test('a card picture is held only while its card is near the canvas', () => {
  const img = (top, src) => { const a = { 'data-src': src }; if (src && top < 5000) a.src = src; return { top, a, getBoundingClientRect: () => ({ left: 0, right: 100, top, bottom: top + 46 }), getAttribute: k => a[k] ?? null, setAttribute: (k, v) => { a[k] = v; }, removeAttribute: k => { delete a[k]; } }; };
  const near = img(100), far = img(9000), loadedFar = img(9000); loadedFar.a.src = 'x';
  const box = { getBoundingClientRect: () => ({ left: 0, right: 800, top: 0, bottom: 600 }), querySelectorAll: () => [near, far, loadedFar] };
  near.a['data-src'] = 'n.png'; far.a['data-src'] = 'f.png'; loadedFar.a['data-src'] = 'l.png'; delete near.a.src;
  assert.equal(syncPictures(box), 1);
  assert.equal(near.a.src, 'n.png'); assert.equal(far.a.src, undefined); assert.equal(loadedFar.a.src, undefined);
  near.getBoundingClientRect = () => ({ left: 0, right: 100, top: 9000, bottom: 9046 });
  assert.equal(syncPictures(box), 0); assert.equal(near.a.src, undefined, 'a card that left the view frees its picture');
});
