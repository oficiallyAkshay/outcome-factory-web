// Readings are placed by index from the left edge at one fixed gap; the gap shrinks only when they no longer fit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { place, SPAN } from '../web/card/proof-chart-parts.js';

const W = 580, GAP = W / SPAN;

test('3 readings start at the left edge at the fixed gap, the rest of the width empty', () => {
  const xs = place(3, W);
  assert.equal(xs[0], 0);
  assert.ok(Math.abs(xs[1] - GAP) < 1e-9 && Math.abs(xs[2] - 2 * GAP) < 1e-9);
  assert.ok(xs[2] < W / 2);
});

test('readings that no longer fit fill the width with equal gaps smaller than the fixed gap', () => {
  const xs = place(200, W);
  assert.equal(xs[0], 0);
  assert.ok(Math.abs(xs[199] - W) < 1e-9);
  const gaps = xs.slice(1).map((x, i) => x - xs[i]);
  for (const g of gaps) { assert.ok(Math.abs(g - gaps[0]) < 1e-9); assert.ok(g < GAP); }
});

test('the fixed gap holds up to the count that fills the width', () => {
  const xs = place(SPAN + 1, W);
  assert.ok(Math.abs(xs.at(-1) - W) < 1e-9);
});

test('one reading is a single dot at the left edge', () => {
  assert.deepEqual(place(1, W), [0]);
});
