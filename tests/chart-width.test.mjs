// The watched line's chart on the outcome page (web/chart.js), in headless Chrome. It is drawn at the width of its box; the side pane can
// narrow after that draw. The chart once stayed shrunk then, with all below it 100 px too high.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chrome, inChrome } from './helpers/chart-page.mjs';

test('a chart keeps its full height when its box narrows after the draw', { skip: !chrome && 'no Chrome here' }, async () => {
  const data = JSON.stringify({ series: [{ at: '2026-01-01', v: 4 }, { at: '2026-01-09', v: 2 }], target: 1 }).replace(/"/g, '&quot;');
  const res = await inChrome(`<div id="box" style="width:1100px"><div class="chart" data-chart="${data}"></div></div>`, `
import { drawCharts } from '/web/chart.js';
const box = document.getElementById('box'), size = () => { const r = box.querySelector('svg').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
drawCharts(document); out.wide = size();
box.style.width = '380px';
for (let i = 0; i < 50 && box.querySelector('svg').getAttribute('width') !== '380'; i++) await new Promise(r => setTimeout(r, 20));
out.narrow = size();
`);
  assert.deepEqual(res, { wide: [1100, 156], narrow: [380, 156] });
});
