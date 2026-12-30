// A draw asks for the next frame and, as a fallback, a 100 ms timer for a covered window. The frame that comes first takes the timer away:
// a window that draws every second (the meters strip, the running clock) must not leave a timer waiting for each draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { invalidate, onDraw, resetDraw } from '../web/core/store.js';

test('a draw that ran on its frame leaves no timer waiting', async () => {
  const keep = { raf: globalThis.requestAnimationFrame, st: globalThis.setTimeout, ct: globalThis.clearTimeout };
  const live = new Set();
  globalThis.requestAnimationFrame = f => queueMicrotask(f);
  globalThis.setTimeout = (f, ms) => { const t = keep.st(() => { live.delete(t); f(); }, ms); live.add(t); return t; };
  globalThis.clearTimeout = t => { live.delete(t); keep.ct(t); };
  try {
    let drawn = 0; onDraw(() => { drawn++; });
    for (let i = 0; i < 50; i++) { invalidate('meters'); await new Promise(r => queueMicrotask(r)); await new Promise(r => queueMicrotask(r)); }
    assert.ok(drawn >= 50, `drew ${drawn} times`);
    assert.equal(live.size, 0, `${live.size} timers wait after ${drawn} draws`);
  } finally {
    resetDraw(); live.forEach(t => keep.ct(t));
    Object.assign(globalThis, { requestAnimationFrame: keep.raf, setTimeout: keep.st, clearTimeout: keep.ct });
    if (!keep.raf) delete globalThis.requestAnimationFrame;
  }
});
