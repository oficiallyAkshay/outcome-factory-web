// The chart's marks, checked in headless Chrome with the page's own styles: red only where a reading failed (a reading past a limit
// failed, work on the way or not) and it shows at rest, an
// unread check is a plain question mark that is not the red of a miss, no line is dashed, and the chart never tells the next check.
// Skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartHtml } from '../web/card/proof-chart.js';
import { chrome, inChrome, panel } from './helpers/chart-page.mjs';
import { FORMS, chart, pt, unread } from './helpers/charts.mjs';

const CASES = {
  ...FORMS,
  waiting: chart('limit', [pt(18, 40, true), pt(19, 73, false, { kind: 'wait' })], { goal: { comparison: '<=', number: 60, unit: 'seconds' }, unit: 'seconds' }), // over its limit while work is on the way: red all the same
  clean: chart('fall', [pt(18, 9), pt(19, 5), unread(20), pt(21, 3)]), // falling, none of them a failure
  late: chart('fall', [pt(18, 9), pt(19, 5), unread(21)]) // the newest was not read
};
const script = `
import { drawProofCharts } from '/web/card/proof-chart.js';
await drawProofCharts(document);
for (const b of document.querySelectorAll('.oc-lt')) {
  const pc = b.querySelector('.pc-host');
  const probe = document.createElement('i'); b.append(probe);
  const colour = n => { probe.style.color = 'var(' + n + ')'; return getComputedStyle(probe).color; };
  const bad = [colour('--bad'), colour('--bad-text')]; probe.remove();
  const all = pc ? [...pc.querySelectorAll('*')] : [];
  const red = all.filter(e => { const s = getComputedStyle(e); return e.checkVisibility() && (e.matches('.lx-bar.miss i, .lx-days i.miss, .lx-it.miss .bg, .lx-red, .lx-red path, .lx-end circle') && [s.backgroundColor, s.fill, s.stroke].some(c => bad.includes(c))); }).length;
  const q = [...(pc?.querySelectorAll('text, i.gap') ?? [])].filter(t => t.textContent === '?');
  out[b.dataset.k] = { red, unread: q.map(t => getComputedStyle(t)[t.tagName === 'text' ? 'fill' : 'color']), bad,
    dashed: all.filter(e => e.hasAttribute('stroke-dasharray') || !['none', ''].includes(getComputedStyle(e).strokeDasharray) && e instanceof SVGElement || /dashed/.test(getComputedStyle(e).borderTopStyle)).length,
    text: b.innerText, label: pc?.getAttribute('aria-label') ?? '', axis: pc?.querySelector('.lx-axis')?.innerText ?? '' };
}
`;

test('red only on the failed stretch and shown at rest; an unread check is a plain question mark; no dashes', { skip: !chrome && 'no Chrome here' }, async () => {
  const res = await inChrome(Object.entries(CASES).map(([k, c]) => panel(k, chartHtml(c, 'A step'))).join(''), script);
  for (const k of ['fall', 'limit', 'waiting', 'streak', 'list', 'yesno']) assert.ok(res[k].red > 0, `${k}: its miss shows in red without a pointer`);
  for (const k of ['climb', 'share', 'change', 'clean', 'late']) assert.equal(res[k].red, 0, `${k}: nothing failed, nothing is red`);
  for (const k of ['fall', 'limit', 'yesno', 'clean', 'late']) {
    assert.ok(res[k].unread.length, `${k}: the unread check is a question mark`);
    for (const c of res[k].unread) assert.ok(!res[k].bad.includes(c), `${k}: not the red of a miss`);
  }
  for (const [k, r] of Object.entries(res)) {
    assert.equal(r.dashed, 0, `${k}: no dashes`);
    assert.doesNotMatch(r.text + r.label, /next (check|in)/i, `${k}: the next check is the panel's to tell`);
  }
  assert.match(res.clean.axis, /Now/);
  assert.doesNotMatch(res.late.axis, /Now/, 'the value is not held up to now over a newer unread check');
});
