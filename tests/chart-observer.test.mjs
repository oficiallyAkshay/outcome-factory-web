// A chart box that left the page stops being watched. The size watcher held every box it was ever given, so a window open for a day
// kept each redrawn chart (and the drawing inside it) alive.
import test from 'node:test';
import assert from 'node:assert/strict';

test('a chart box that left the page is not watched any more', async () => {
  const watched = new Set();
  let report;
  globalThis.ResizeObserver = class { constructor(f) { report = f; } observe(el) { watched.add(el); } unobserve(el) { watched.delete(el); } };
  const { drawCharts } = await import('../web/chart.js');
  const boxes = Array.from({ length: 50 }, () => ({ isConnected: true, clientWidth: 0, dataset: {} }));
  for (const b of boxes) drawCharts({ querySelectorAll: () => [b] });
  assert.equal(watched.size, 50);
  for (const b of boxes.slice(0, 49)) b.isConnected = false; // a redraw replaced them
  report(boxes.map(target => ({ target })));
  assert.deepEqual([...watched], [boxes[49]]);
});
