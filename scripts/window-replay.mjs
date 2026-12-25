// The replay of a day against the held board (the gets switch): a log of what the engine did and what the window saw, run through the
// window's own held board (web/model/held.js). Prints {changes, checks, differences, first, seconds}; exits 0 when no read differed,
// 1 on a difference. A log is a JSON list of events: { type: 'row', row } (the engine moved a row and the stream sent it), { type: 'lost',
// row } (the engine moved it and the link was down: no message), { type: 'down' } (the link drops: the board gaps, and a read while it is down is never held), { type: 'up' } (it opens again: a gap), { type: 'gap' } (a `board` or `reset` event, or a link that opened
// again), { type: 'restart' } (the engine started again: its rows stay, the stream opens again), { type: 'update' } (the window was
// replaced: its held board starts empty) and { type: 'read' } (a full read of the engine's rows, answered when it began and landing
// after the `during` rows listed on it). `start` is the engine's rows at the beginning.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { heldBoard, applyRow } from '../web/model/held.js';

export function replay({ start, events }) {
  let truth = start, board = heldBoard(), down = false;
  const tally = () => board.tally;
  let total = { changes: 0, checks: 0, differences: 0, first: null };
  const keep = () => { const t = tally(); total.changes += t.changes; total.checks += t.checks; total.differences += t.differences; total.first ??= t.first && { ...t.first, check: total.checks + t.first.check, changes: total.changes + t.first.changes }; };
  const t0 = Date.now();
  board.full(truth, board.begin()); // the first read
  for (const e of events) {
    if (e.type === 'row' || e.type === 'lost') {
      truth = applyRow(truth, e.row);
      if (e.type === 'row') board.apply(e.row);
    } else if (e.type === 'down') { down = true; board.gap(); }
    else if (e.type === 'up') { down = false; board.gap(); }
    else if (e.type === 'gap' || e.type === 'restart') board.gap();
    else if (e.type === 'update') { keep(); board = heldBoard(); board.full(truth, board.begin()); }
    else if (e.type === 'read') {
      const began = board.begin(), answer = truth;
      for (const r of e.during ?? []) { truth = applyRow(truth, r); board.apply(r); }
      board.full(answer, began, !down);
    }
  }
  keep();
  return { ...total, seconds: (Date.now() - t0) / 1000 };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) { console.error('usage: node scripts/window-replay.mjs <log.json>'); process.exit(2); }
  const r = replay(JSON.parse(readFileSync(file, 'utf8')));
  console.log(JSON.stringify(r));
  process.exit(r.differences ? 1 : 0);
}
