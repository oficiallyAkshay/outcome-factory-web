process.env.TZ = 'America/New_York'; // the reader's own zone in these tests
// A climb shows its progress however far its goal is: 2 of 50 is lifted off the floor and, with no change between its checks, drawn up
// from zero. Drawn in headless Chrome with the page's own styles; the drawing test skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartHtml } from '../web/card/proof-chart.js';
import { climbScale, risesFromZero } from '../web/card/proof-chart-parts.js';
import { chrome, inChrome, panel } from './helpers/chart-page.mjs';
import { chart, pt } from './helpers/charts.mjs';

const climb = (vals, goal, extra = {}) => chart('climb', vals.map((v, i) => pt(18 + i, v)), { goal: { comparison: '>=', number: goal, unit: 'count' }, ...extra });
const at = (v, goal) => { const s = climbScale([pt(18, v)], goal); return (v / goal) ** (s.exponent ?? 1); };

test('a climb far below its goal sits a fifth of the way up; from there on the scale is even', () => {
  for (const [v, g] of [[2, 50], [1, 1000], [9, 50]]) assert.ok(Math.abs(at(v, g) - .2) < 1e-9, `${v} of ${g}`);
  assert.deepEqual(climbScale([pt(18, 10)], 50), {});
  assert.deepEqual(climbScale([pt(18, 0)], 50), {}, 'zero stays on the floor');
  assert.deepEqual(climbScale([pt(18, -1), pt(19, 2)], 50), {});
});

test('only a count that has not moved rises from zero', () => {
  const rises = c => risesFromZero(c, c.points);
  assert.equal(rises(climb([2, 2], 50)), true);
  assert.equal(rises(climb([2], 50)), false, 'one reading draws no line');
  assert.equal(rises(climb([0, 0], 50)), false);
  assert.equal(rises(climb([1, 2], 50)), false, 'it shows its own movement');
  assert.equal(rises(climb([2, 2], 50, { cutSince: 1 })), false, 'earlier readings exist');
  assert.equal(rises(climb([2, 2], 50, { unit: 'percent' })), false, 'a measure has no start at zero');
});

test('the drawn line leaves the floor and moves; a reading keeps its own time and value', { skip: !chrome && 'no Chrome here' }, async () => {
  const cases = { same: climb([2, 2, 2], 50), moved: climb([1, 2], 50), zero: climb([0, 0], 50), near: climb([10, 40], 50), pct: climb([2, 2], 50, { unit: 'percent' }) };
  const res = await inChrome(Object.entries(cases).map(([k, c]) => panel(k, chartHtml(c, 'A step'))).join(''), `
import { drawProofCharts } from '/web/card/proof-chart.js';
await drawProofCharts(document);
for (const b of document.querySelectorAll('.oc-lt')) {
  const pc = b.querySelector('.pc-host'), line = pc.querySelector('.lx-line path') ?? pc.querySelector('path.lx-line'), r = line.getBBox(), dot = pc.querySelector('.lx-end circle').getBoundingClientRect(), svg = pc.querySelector('svg').getBoundingClientRect();
  pc.focus(); pc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
  out[b.dataset.k] = { rise: r.height, end: svg.bottom - 20 - (dot.top + dot.height / 2), axis: pc.querySelector('.lx-axis').innerText, first: pc.querySelector('.lx-ct2').textContent };
}`);
  assert.ok(res.same.rise > 15 && res.same.end > 15, JSON.stringify(res.same));
  assert.match(res.same.axis, /Start[\s\S]*Now/);
  assert.match(res.same.first, /^2 • Dec 18, 9:00/, 'the start is no reading');
  assert.ok(res.moved.rise > 5 && res.moved.end > 15, JSON.stringify(res.moved));
  assert.match(res.moved.axis, /Dec 18/);
  assert.equal(res.zero.rise, 0, 'nothing done yet is flat on the floor');
  assert.ok(res.near.end > 60 && res.near.end < 75, `40 of 50 on an even scale: ${res.near.end}`);
  assert.equal(res.pct.rise, 0);
  assert.ok(res.pct.end > 15);
});
