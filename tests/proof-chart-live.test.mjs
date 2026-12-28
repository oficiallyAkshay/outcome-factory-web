process.env.TZ = 'America/New_York'; // the reader's own zone in these tests
// The step panel's charts, drawn in headless Chrome with the page's own styles (web/card/proof-chart.js): each of the eight forms draws
// its readings, and so do one reading, none and a list the engine cut short. Pointing at a reading and the arrow keys write its value,
// time, result and reason under the chart, never over it, and neither moves or resizes the panel. A drawn chart is drawn again only
// when its JSON or its width changes. Skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartHtml } from '../web/card/proof-chart.js';
import { chrome, inChrome, panel } from './helpers/chart-page.mjs';
import { FORMS, chart, pt, d } from './helpers/charts.mjs';

const CASES = {
  ...FORMS,
  one: chart('fall', [pt(18, 7)]),
  none: chart('fall', []),
  cut: { ...chart('fall', [pt(17, 9), pt(18, 8), pt(19, 6)]), cutSince: d(12) }
};
const script = `
import { drawProofCharts } from '/web/card/proof-chart.js';
import { morph } from '/web/core/morph.js';
const ev = (el, type, init) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : KeyboardEvent)(type, { bubbles: true, cancelable: true, ...init }));
await drawProofCharts(document);
for (const b of document.querySelectorAll('.oc-lt')) {
  const pc = b.querySelector('.pc-host'), plot = pc.querySelector('.pc-plot'), tip = pc.querySelector('.lx-ct2'), r0 = b.getBoundingClientRect(), k = b.dataset.k;
  const o = out[k] = { drawn: pc.classList.contains('pc-on'), plot: !!plot, idle: tip?.textContent ?? '', hover: [], keys: [], text: pc.innerText,
    lines: pc.querySelectorAll('.lx-line').length, area: pc.querySelectorAll('[aria-label="area"]').length, ends: pc.querySelectorAll('.lx-end circle').length,
    cells: pc.querySelectorAll('.lx-days i').length, bars: pc.querySelectorAll('.lx-bar').length, items: pc.querySelectorAll('.lx-it').length,
    small: [...pc.querySelectorAll('text, span, i, small, a')].filter(e => e.textContent && parseFloat(getComputedStyle(e).fontSize) < 12).length };
  if (plot) {
    const pr = plot.getBoundingClientRect();
    for (const f of [0.02, 0.98]) { ev(plot, 'pointermove', { clientX: pr.left + pr.width * f, clientY: pr.top + 4 }); o.hover.push(tip.textContent); }
    const tr = tip.getBoundingClientRect(); o.under = tr.top >= pr.bottom - 0.5; o.inside = tr.left >= pr.left - 0.5 && tr.right <= pr.right + 0.5;
    o.clipped = tip.scrollWidth > tip.clientWidth + 1;
    ev(plot, 'pointerleave', {}); o.left = tip.textContent;
    pc.focus({ preventScroll: true }); o.focused = tip.textContent;
    for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) { ev(pc, 'keydown', { key }); o.keys.push(tip.textContent); }
    o.sel = pc.querySelectorAll('.lx-days i.sel').length;
  }
  const r1 = b.getBoundingClientRect(); o.moved = [r1.left - r0.left, r1.top - r0.top, r1.width - r0.width, r1.height - r0.height];
  o.out = [...b.querySelectorAll('*')].filter(e => { const x = e.getBoundingClientRect(); return x.width && (x.left < r1.left - 0.5 || x.right > r1.right + 0.5); }).length;
}
// Drawn once for its JSON: the same nodes stay; a new JSON (as a redraw of the panel gives it) draws again.
const box = document.querySelector('[data-k=fall]'), host = box.querySelector('.pc-host'), first = host.querySelector('svg');
morph(box, box.dataset.same); await drawProofCharts(box);
out.again = { same: host.querySelector('svg') === first && box.querySelector('.pc-host') === host };
morph(box, box.dataset.next); await drawProofCharts(box);
out.again.redrawn = host.querySelector('svg') !== first && box.querySelector('.pc-host') === host;
// The chart's JSON changes while a draw waits for the plot library: the newest JSON is the one drawn.
morph(box, box.dataset.same); const waiting = drawProofCharts(box); morph(box, box.dataset.next); await waiting; await drawProofCharts(box);
out.race = host.querySelector('svg').getAttribute('aria-label');
out.again.tip = (host.focus(), host.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })), host.querySelector('.lx-ct2').textContent);
host.blur(); out.again.blurred = host.querySelector('.lx-ct2').textContent;
`;
const attr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const fallNext = { ...FORMS.fall, points: [...FORMS.fall.points, pt(26, 9)] };

test('each form draws its readings; a reading is marked by pointer and arrow keys under the chart without moving the panel', { skip: !chrome && 'no Chrome here' }, async () => {
  const body = Object.entries(CASES).map(([k, c]) => panel(k, chartHtml(c, 'A step'))).join('')
    .replace('data-k="fall"', `data-k="fall" data-same="${attr(chartHtml(FORMS.fall, 'A step'))}" data-next="${attr(chartHtml(fallNext, 'A step'))}"`);
  const res = await inChrome(body, script);
  for (const k of Object.keys(CASES)) {
    const r = res[k];
    assert.ok(r.drawn, `${k}: drawn`);
    assert.deepEqual(r.moved, [0, 0, 0, 0], `${k}: reading never moves or resizes the panel`);
    assert.equal(r.out, 0, `${k}: nothing lies outside the panel`);
    assert.equal(r.small, 0, `${k}: all text is 12 px or more`);
    if (!r.plot || k === 'list') continue;
    if (k !== 'streak') for (const t of [...r.hover, ...r.keys]) assert.match(t, /(^| • )Dec \d+, \d+:\d\d (AM|PM)( • |$)/, `${k}: the reading says its time: ${t}`);
    assert.ok(r.under && r.inside && !r.clipped, `${k}: the words stand under the chart, whole`);
    assert.ok(r.focused, `${k}: focus marks the newest reading`);
    if (CASES[k].points.length > 1) assert.notEqual(r.keys[3], r.keys[4], `${k}: Home and End reach the two ends`);
    assert.equal(r.idle, '', `${k}: nothing stands as a hint at rest`);
    assert.equal(r.left, '', `${k}: the pointer gone, the words go`);
  }
  for (const k of ['fall', 'climb', 'limit']) {
    assert.deepEqual([res[k].ends, res[k].lines > 0], [1, true], `${k}: one line, one end dot`);
    assert.notEqual(res[k].hover[0], res[k].hover[1], `${k}: the pointer reads different readings along the chart`);
    assert.equal(res[k].keys.length, 5);
  }
  assert.match(res.fall.hover[0], /^64 files left • Dec 18, 9:00 AM$/, 'value and time, on the Eastern clock');
  assert.match(res.limit.keys.join('|'), /73 s • Dec 22, 9:00 AM • Failed/);
  assert.match(res.fall.keys.join('|'), /Unread • Dec 22, 9:00 AM • the page answered 503|64 files left/);
  assert.match(res.limit.keys.join('|'), /Unread • Dec 23, 9:00 AM • the page answered 503/, 'an unread check gives its reason');
  assert.match(res.climb.keys.concat(res.climb.hover).join('|'), /Skipped • Dec 21, 9:00 AM • the queue was paused|31 • Dec 25/);
  assert.deepEqual([res.streak.cells, res.streak.sel, res.yesno.cells, res.yesno.sel], [9, 1, 3, 1], 'one cell marked');
  assert.equal(res.share.bars, 1);
  assert.equal(res.change.bars, 2);
  assert.equal(res.list.items, 3);
  assert.match(res.streak.focused, /^Run 44 • Passed$/, 'focus marks the newest, never a pass still to come');
  assert.equal(res.streak.keys[4], 'Pass 7 • Not yet');
  assert.match(res.share.focused, /^94% • Dec 26/);
  assert.deepEqual([res.one.lines, res.one.area, res.one.ends], [0, 0, 1], 'one reading draws its dot and no false line');
  assert.match(res.one.text, /One reading so far/);
  assert.match(res.one.text, /Dec 18/, 'one reading is dated by itself');
  assert.deepEqual([res.none.lines, res.none.ends], [0, 0]);
  assert.match(res.none.text, /No reading yet/);
  assert.match(res.cut.text, /Earlier readings are not shown/);
  assert.match(res.fall.text, /Now/, 'the time axis ends when it is drawn');
  assert.deepEqual([res.again.same, res.again.redrawn], [true, true], 'drawn again only when the JSON changes');
  assert.match(res.race, /to 9\./, 'a chart that changes while the library loads draws its newest readings');
  assert.equal(res.again.blurred, '', 'a marked reading says nothing once the chart loses the focus');
  assert.match(res.again.tip, /^9 files left • Dec 26/);
});
