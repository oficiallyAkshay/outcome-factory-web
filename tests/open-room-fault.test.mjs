import test from 'node:test';
import assert from 'node:assert/strict';
import { openRoom } from '../web/graph/input.js';

test('openRoom catches a failure and records the room and state it met', () => {
  const warns = [];
  const orig = console.warn; console.warn = (...a) => warns.push(a);
  try {
    const box = { _room: null };
    const c = { pos: { get() { throw new Error('boom'); }, size: 3 }, arr: { on: false } };
    assert.doesNotThrow(() => openRoom(box, c, { dataset: { id: 'r1' } }));
  } finally { console.warn = orig; }
  assert.equal(warns.length, 1);
  assert.equal(warns[0][1].room, 'r1');
  assert.equal(warns[0][1].error, 'boom');
});
test('openRoom with an element that has no dataset does not throw', () => {
  assert.doesNotThrow(() => openRoom({}, { pos: new Map(), size: new Map() }, {}));
});
