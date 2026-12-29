// Two recordings of the real page in Chrome read the same (split from tests/front-end-check.test.mjs so the slow recording runs beside the rest).
import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, plantsCaught, record, findChrome, SIZES, SCREENS } from '../scripts/front-end-check.mjs';

test('two recordings of the real page in Chrome read the same, and a planted bad case is counted in the real model', { skip: !findChrome() && 'no Chrome here', timeout: 240000 }, async () => {
  const opts = { sizes: { desktop: SIZES.desktop }, screens: { home: SCREENS.home, outcome: SCREENS.outcome }, keys: ['?'], clicks: 2 };
  const [a, b] = await Promise.all([record(opts), record(opts)]); // side by side: each in its own Chrome
  const cells = Object.values(a.sizes.desktop);
  assert.ok(cells.every(c => c.controls.length > 3), 'the page draws its controls');
  assert.equal(compare(a, b).count, 0, compare(a, b).first.join('; '));
  assert.ok(plantsCaught(a), 'a moved and a dead button are counted in the real model');
});
