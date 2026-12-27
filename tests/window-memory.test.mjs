// The window stays small under repeated live updates: held memory stays flat, and each read allocates little.
// A board of 6,400 tickets with their text is read again and again, as a busy board does while jobs run. Each read used to build
// a ticket map and a column map for every outcome, and a text-sized signature for every ticket, which a busy window repeats all day.
// A read also built the outcomes twice (once before the details, once after); it builds them once when the engine lists the open questions.
// The ticket map and the outcome map of the view model are built when a page reads them, so a read for Home (which asks for neither) builds none.
import test from 'node:test';
import assert from 'node:assert/strict';
import inspector from 'node:inspector';
import v8 from 'node:v8';
import vm from 'node:vm';
import { bootBig, bigBoard } from './helpers/big-board.mjs';
import { load } from '../web/ctl/load.js';

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
const mb = n => n / 1048576;
const heldMb = () => { gc(); gc(); return mb(process.memoryUsage().heapUsed); };
const post = (s, m, p) => new Promise((res, rej) => s.post(m, p, (e, r) => (e ? rej(e) : res(r))));
const sampled = async fn => { // the bytes allocated while fn runs, kept or freed (a sampling profile, so about, never exact)
  const s = new inspector.Session(); s.connect();
  await post(s, 'HeapProfiler.enable');
  await post(s, 'HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await fn();
  const { profile } = await post(s, 'HeapProfiler.stopSampling');
  s.disconnect();
  let total = 0; const walk = n => { total += n.selfSize; n.children.forEach(walk); }; walk(profile.head);
  return mb(total);
};

test('repeated live updates keep held memory flat and allocate little for each read', { timeout: 180000 }, async () => {
  const keepAlive = setInterval(() => {}, 1000);
  const board = bigBoard();
  board.tickets.forEach((t, i) => { t.body = `${'Some words of the ticket text. '.repeat(250)}${i}`; });
  const b = await bootBig(board);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const READS = 20;
  const readsOf = async from => { for (let i = 0; i < READS; i++) { board.tickets[5 + (i % 10)].updated = Date.now() + from + i; await load(); b.dom.flushFrames(3); await wait(2); } };
  try {
    await readsOf(0);
    const base = heldMb();
    const allocated = await sampled(() => readsOf(1000));
    await readsOf(2000);
    const held = heldMb();
    assert.ok(held - base < 10, `held memory grew ${(held - base).toFixed(1)} MB over ${READS * 2} reads`);
    assert.ok(allocated / READS < 22.8, `each read allocated ${(allocated / READS).toFixed(1)} MB`);
    assert.deepEqual(b.errors, []);
  } finally { b.stop(); clearInterval(keepAlive); }
});
