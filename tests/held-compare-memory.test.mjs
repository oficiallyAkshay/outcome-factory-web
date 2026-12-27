// A full read is compared with the held board field by field. The compare must not copy each ticket's text into a new string:
// on a board of 6,400 tickets with their text that was about 100 MB of short-lived strings for every read, which a busy window repeats all day.
import test from 'node:test';
import assert from 'node:assert/strict';
import { differing } from '../web/model/held.js';

const board = () => Array.from({ length: 6400 }, (_, i) => ({ id: `T-${i}`, stage: 'done', title: `Ticket ${i}`, body: `${'Some words of the ticket text. '.repeat(250)}${i}`, lines: [{ line: 1, met: true }] }));

test('comparing a full read with the held board copies no ticket text', () => {
  const held = board(), full = board();
  full[7].stage = 'running'; full[9].body += ' changed';
  const real = JSON.stringify; let chars = 0;
  JSON.stringify = (...a) => { const out = real(...a); chars += out?.length ?? 0; return out; };
  let ids;
  try { ids = differing(held, full); } finally { JSON.stringify = real; }
  assert.deepEqual(ids, ['T-7', 'T-9']);
  assert.ok(chars < 1_000_000, `the compare built ${(chars / 1048576).toFixed(1)} MB of text`);
});

test('a changed list inside a row is still found', () => {
  const a = [{ id: 'x', stage: 's', lines: [{ n: 1 }] }], b = [{ id: 'x', stage: 's', lines: [{ n: 2 }] }];
  assert.deepEqual(differing(a, b), ['x']);
  assert.deepEqual(differing(a, [{ id: 'x', stage: 's', lines: [{ n: 1 }] }]), []);
});
