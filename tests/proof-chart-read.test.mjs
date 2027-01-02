process.env.TZ = 'America/New_York'; // the reader's own zone in these tests
// A line chart that reads without a pointer, and a line's named items under its chart (web/card/proof-chart.js), drawn in headless
// Chrome with the page's own styles. The scale starts at 0 and names 0 and the highest reading at the left; the goal, limit or floor
// is named on its own rule inside the plot, so the right margin holds no label; the end of each large move has a dot and its value,
// at most five, never the newest reading, none over another and none under a dot; a reading past a limit is red while the line still
// waits. A number proof whose newest check-in holds named items draws its line and one row an item. Skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartHtml } from '../web/card/proof-chart.js';
import { chrome, inChrome, panel } from './helpers/chart-page.mjs';
import { FORMS, chart, pt, unread, d } from './helpers/charts.mjs';

const hours = { goal: { comparison: '<=', number: 24, unit: 'hours' }, unit: 'hours' };
const areas = ['Sign-in', 'Billing', 'Search', 'Exports', 'Settings', 'Backups'].map((name, i) => ({ name, ok: i !== 1 && i !== 4, url: i ? null : 'https://example.com/area/1' }));
const series = (vs, extra = {}, form = 'fall') => chart(form, vs.map((v, i) => pt(10 + i, v, false, form === 'limit' ? { ok: /^>/.test(extra.goal.comparison) ? v >= extra.goal.number : v <= extra.goal.number } : {})), extra);
const CASES = {
  // "0 review findings open across 6 areas": the count falls from 15 to 2, and the newest check-in names the six areas
  rows: series([15, 11, 9, 6, 4, 2], { items: areas }),
  bare: series([15, 11, 9, 6, 4, 2]),
  list: FORMS.list,
  // "the newest backup is at most 24 hours old", far over its limit
  limit: series([20, 60, 150, 90, 30], hours, 'limit'),
  peak: series([3, 4, 9, 4, 3, 2]),
  zigzag: series([5, 40, 8, 38, 6, 44, 9, 36, 4, 41, 7, 39, 5, 30, 12]),
  // over the limit while work is on the way: the line is not met
  waiting: chart('limit', [pt(18, 4, true), pt(19, 9, false, { kind: 'wait' }), pt(20, 7, false, { kind: 'wait' })], { goal: { comparison: '<=', number: 4, unit: 'hours' }, unit: 'hours' }),
  floor: series([2, 5, 9, 12], { goal: { comparison: '>=', number: 10, unit: 'count' } }, 'limit'),
  climb: chart('climb', [pt(12, 0), pt(15, 30), pt(19, 20), pt(24, 80)], { goal: { comparison: '>=', number: 100, unit: 'count' } }),
  one: chart('limit', [pt(18, 150, false)], hours),
  narrow: series([15, 22, 9, 6, 14, 2], { unit: 'files left', goal: { comparison: '<=', number: 0, unit: 'files left' }, items: areas }),
  cut: series([15, 11, 2], { items: areas.slice(0, 3), itemsCut: 3 }),
  flat: series([0, 0, 0]),
  low: chart('climb', [pt(12, 0), pt(15, 1), pt(19, 2)], { goal: { comparison: '>=', number: 100, unit: 'count' } }),
  // the same readings under a limit far above them: this scale is even, so they lie on the 0
  floorHug: series([0, 1, 2], { goal: { comparison: '<=', number: 100, unit: 'count' } }, 'limit'),
  share: series([40, 95, 60, 20], { goal: { comparison: '<=', number: 50, unit: 'percent' }, unit: 'percent' }, 'limit'),
  dip: series([5, 0, 3, 2]),
  both: series([-4, 3], { goal: { comparison: '<=', number: 0, unit: 'count' } }),
  // The first checks were not read, then a value far over the limit that hardly moves, then a fall: long raw numbers all along
  stale: chart('limit', [...Array.from({ length: 13 }, (_, i) => unread(1 + i)), ...[158.21, 158.3012345, 158.49721027777778, 158.75498944444445, 158.7012345, 7.8, 7.89].map((v, i) => pt(14 + i, v, v <= 24))], hours),
  under: series([-4, -9, -2], { goal: { comparison: '>=', number: null, unit: 'count' } }, 'climb')
};
const script = `
import { drawProofCharts } from '/web/card/proof-chart.js';
await drawProofCharts(document);
for (const b of document.querySelectorAll('.oc-lt')) {
  const pc = b.querySelector('.pc-host'), svg = pc.querySelector('svg.lx-c'), s = svg?.getBoundingClientRect();
  const probe = document.createElement('i'); b.append(probe); probe.style.color = 'var(--bad)'; const bad = getComputedStyle(probe).color; probe.remove();
  const box = e => { const r = e.getBoundingClientRect(); return { x0: r.left - s.left, x1: r.right - s.left, y0: r.top - s.top, y1: r.bottom - s.top }; };
  const texts = c => [...(svg?.querySelectorAll(c + ' text') ?? [])].map(t => ({ text: t.textContent, ...box(t) }));
  const line = c => { const l = svg?.querySelector(c + ' line'); return l ? box(l) : null; };
  const all = svg ? [...svg.querySelectorAll('*')] : [], after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const circles = all.filter(e => e.tagName === 'circle'), vals = [...(svg?.querySelectorAll('.lx-val text') ?? [])];
  const rows = pc.querySelector('.pc-rows'), axis = pc.querySelector('.lx-axis'), pr = b.getBoundingClientRect();
  out[b.dataset.k] = {
    label: pc.getAttribute('aria-label'), img: svg?.getAttribute('aria-label') ?? '', width: s?.width ?? 0, height: s?.height ?? 0,
    lines: pc.querySelectorAll('.lx-line').length, ends: pc.querySelectorAll('.lx-end circle').length, items: pc.querySelectorAll('.lx-it').length,
    under: rows && axis ? rows.getBoundingClientRect().top >= axis.getBoundingClientRect().bottom - 0.5 : null, inPlot: pc.querySelectorAll('.pc-plot .lx-it').length,
    links: pc.querySelectorAll('.pc-rows a[href]').length, failedRows: pc.querySelectorAll('.pc-rows .lx-it.miss').length,
    ticks: texts('.lx-tick'), goal: texts('.lx-goal'), vals: texts('.lx-val'), zero: line('.lx-zero'), rule: line('.lx-rule'),
    path: svg?.querySelector('.lx-line path') ? box(svg.querySelector('.lx-line path')) : null,
    moves: svg?.querySelectorAll('.lx-move circle').length ?? 0, over: vals.every(v => circles.every(c => after(c, v))),
    red: [...(svg?.querySelectorAll('.lx-red path') ?? [])].filter(e => getComputedStyle(e).stroke === bad && e.closest('[clip-path]')).length,
    endRed: [...(svg?.querySelectorAll('.lx-end circle') ?? [])].filter(e => getComputedStyle(e).fill === bad).length,
    cut: all.filter(e => e.tagName === 'text').filter(t => { const r = box(t); return r.x0 < -0.5 || r.x1 > s.width + 0.5 || r.y0 < -0.5 || r.y1 > s.height + 0.5; }).map(t => t.textContent),
    out: [...b.querySelectorAll('*')].filter(e => !e.matches('.lx-cx, .lx-cd')).filter(e => { const x = e.getBoundingClientRect(); return x.width && (x.left < pr.left - 0.5 || x.right > pr.right + 0.5); }).map(e => e.tagName + '.' + (e.getAttribute('class') ?? '') + ' ' + e.textContent.slice(0, 20) + ' ' + Math.round(e.getBoundingClientRect().left - pr.left) + ' ' + Math.round(e.getBoundingClientRect().right - pr.left)),
    gaps: texts('').filter(t => t.text === '?'), text: pc.innerText
  };
}
`;
const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
let res;
const drawn = async () => (res ??= await inChrome(Object.entries(CASES).map(([k, c]) => panel(k, chartHtml(c, 'A step')).replace('class=', k === 'narrow' ? 'style="width:240px" class=' : 'class=')).join(''), script));
const skip = !chrome && 'no Chrome here';

test('a number proof with named items draws its line and one row an item under it; with none it draws no rows; a list draws rows as before', { skip }, async () => {
  const { rows, bare, list, cut } = await drawn();
  assert.deepEqual([rows.lines, rows.ends, rows.items], [1, 1, 6], 'the line, its end dot and six rows');
  assert.equal(rows.under, true, 'the rows stand under the chart and its time axis');
  assert.deepEqual([rows.failedRows, rows.links, rows.inPlot], [2, 1, 0], 'a row keeps its mark and its link, and is no part of the picture a pointer reads');
  assert.match(rows.label, /^A step\. 6 readings\. 6 items\. Use the left and right arrow keys/);
  assert.match(rows.img, /6 named items under the chart/);
  assert.match(rows.text, /Sign-in[\s\S]*Backups/);
  assert.deepEqual([bare.lines, bare.items], [1, 0], 'no items, no rows');
  assert.doesNotMatch(bare.label, /item/);
  assert.deepEqual([list.lines, list.items, list.inPlot], [0, 3, 3], 'a list draws its rows alone');
  assert.match(list.label, /^A step\. 3 items$/);
  assert.match(cut.text, /3 more not shown/, 'a cut list of items says so under a chart too');
  // Before the plot library loads the rows already stand in the markup.
  assert.equal((chartHtml(CASES.rows).match(/class="lx-it /g) ?? []).length, 6);
  assert.doesNotMatch(chartHtml(CASES.bare), /lx-it|pc-rows/);
});

test('a limit chart starts at 0 and names 0 and the highest reading at the left', { skip }, async () => {
  const { limit, one } = await drawn();
  assert.deepEqual(limit.ticks.map(t => t.text).sort(), ['0 h', '150 h']);
  const zero = limit.ticks.find(t => t.text === '0 h'), top = limit.ticks.find(t => t.text === '150 h');
  assert.ok(limit.zero, 'a baseline is drawn');
  assert.ok(Math.abs((zero.y0 + zero.y1) / 2 - limit.zero.y0) < 3, '0 is named at the baseline');
  assert.ok(limit.path.y1 <= limit.zero.y0 + 2 && limit.rule.y0 < limit.zero.y0, 'the line and the limit stand over the baseline');
  assert.ok(Math.abs((top.y0 + top.y1) / 2 - limit.path.y0) < 4, 'the highest reading is named at its height');
  for (const t of limit.ticks) assert.ok(t.x0 >= 0 && t.x1 <= limit.zero.x0, `${t.text} stands whole in the left margin`);
  assert.match(limit.img, /Highest 150 h\. Limit 24 h\./);
  assert.deepEqual([one.lines, one.ends, one.ticks.map(t => t.text).sort(), one.cut], [0, 1, ['0 h', '150 h'], []], 'one reading still draws: its dot and the scale');
});

test('the goal is named on its own rule inside the plot, and the right margin holds no label', { skip }, async () => {
  const all = await drawn();
  for (const [k, word] of [['limit', 'Limit 24 h'], ['floor', 'Floor 10'], ['climb', 'Goal 100'], ['rows', 'Goal 0'], ['waiting', 'Limit 4 h']]) {
    const r = all[k], [g] = r.goal, plot = r.zero;
    assert.equal(g.text, word, k);
    assert.ok(g.x0 >= plot.x0 - 0.5 && g.x1 <= plot.x1 + 0.5, `${k}: the label lies inside the plot`);
    assert.ok(plot.x1 >= r.width - 8.5, `${k}: the plot runs to the right edge`);
    assert.deepEqual([...r.ticks, ...r.goal, ...r.vals].filter(t => t.x1 > plot.x1 + 0.5), [], `${k}: no label in the right margin`);
  }
  const rule = all.limit.rule, g = all.limit.goal[0];
  assert.ok(g.y0 > rule.y0 - 20 && g.y1 < rule.y0 + 20, 'the label stands on its rule');
  assert.ok(all.rows.goal[0].y1 <= all.rows.zero.y0 + 1, 'a goal of 0 is named over its rule');
  assert.ok(all.limit.goal[0].x0 > all.limit.width / 2, 'limit: named at the end, where the line (30 h) is farther from the limit than at the start (20 h)');
  assert.ok(all.climb.goal[0].x0 < all.climb.width / 2, 'climb: named at the start, where the line is farther from the goal');
});

test('the end of a large move has a dot and its value: at most five, never the newest reading, none over another', { skip }, async () => {
  const all = await drawn(), { peak, zigzag } = all;
  const at9 = peak.vals.find(v => v.text === '9');
  assert.ok(at9, 'the one peak is named with its value');
  assert.ok(Math.abs(at9.y1 - peak.path.y0) < 8 && at9.y1 <= peak.path.y0 + 2, 'a peak is named over the line');
  assert.ok(!peak.vals.some(v => v.text === '2'), 'the newest reading is not named again');
  assert.equal(peak.moves, peak.vals.length, 'a dot for each value');
  assert.ok(zigzag.vals.length >= 3 && zigzag.vals.length <= 5, `at most five of fourteen turns: ${zigzag.vals.length}`);
  assert.ok(zigzag.vals.some(v => v.text === '44'), 'the largest move is among them');
  assert.ok(!zigzag.vals.some(v => v.text === '12'));
  const low = zigzag.vals.find(v => +v.text < 20);
  assert.ok(low && low.y0 > zigzag.path.y0 + 20, 'a bottom is named under the line');
  for (const [k, r] of Object.entries(all)) {
    if (!r.width) continue;
    const labels = [...r.vals, ...r.goal, ...r.gaps, ...r.ticks];
    labels.forEach((a, i) => labels.slice(i + 1).forEach(b => assert.ok(!hit(a, b), `${k}: ${a.text} and ${b.text} do not overlap`)));
    assert.ok(r.vals.length <= 5, k);
    assert.ok(r.over, `${k}: every value is drawn after every dot`);
    assert.deepEqual(r.cut, [], `${k}: no text is cut at an edge of the chart`);
    assert.deepEqual(r.out, [], `${k}: nothing lies outside the panel`);
  }
  assert.deepEqual([all.flat.lines, all.flat.vals.length, all.flat.ticks.map(t => t.text)], [1, 0, ['0']], 'a flat line at 0 draws with nothing to name');
  assert.ok(all.under.path.y0 >= all.under.zero.y0 - 1 && all.under.path.y1 <= all.under.height, 'readings under 0 draw whole, under the baseline');
  assert.deepEqual(all.low.ticks.map(t => t.text).sort(), ['0', '2'], 'a climb far below its goal is lifted off the 0, so its highest reading is named');
  assert.deepEqual(all.floorHug.ticks.map(t => t.text), ['0'], 'a highest reading that would lie on the 0 at the left is not named there');
  assert.deepEqual(all.share.ticks.map(t => t.text).sort(), ['0%', '95%']);
  assert.ok(all.both.goal[0].y1 <= all.both.zero.y0 + 1, 'a goal of 0 is named over its rule, also with a reading under 0');
  assert.ok(all.narrow.width < 240 && all.narrow.vals.length > 0 && all.narrow.items === 6, 'a narrow panel keeps its values and its rows');
});

test('a reading past a limit is red on a line that is not met', { skip }, async () => {
  const { waiting, limit, floor, peak } = await drawn();
  assert.deepEqual([waiting.red, waiting.endRed], [1, 1], 'the stretch over the limit and the newest reading, both red');
  assert.equal(limit.red, 1);
  assert.equal(limit.endRed, 1, 'its newest reading, 30 h, is over 24 h');
  assert.deepEqual([floor.red, floor.endRed], [1, 0], 'under a floor is red; the newest, over it, is not');
  assert.deepEqual([peak.red, peak.endRed], [0, 0], 'a falling count that only waits is not red');
});

test('checks that were not read share one sign, long numbers are cut, and the limit is named clear of both', { skip }, async () => {
  const { stale } = await drawn();
  assert.equal(stale.gaps.length, 1, 'thirteen unread checks in a row are one question mark');
  assert.deepEqual(stale.ticks.map(t => t.text).sort(), ['0 h', '159 h']);
  assert.deepEqual(stale.vals.filter(v => v.text.startsWith('15')), [], 'a move too small to see is not named again beside the scale');
  assert.equal(stale.goal[0].text, 'Limit 24 h');
  assert.ok(stale.goal[0].y1 <= stale.zero.y0 + 1, 'the limit is not named across the baseline');
  assert.doesNotMatch(stale.text + stale.img, /\d\.\d{3}/, 'no raw number');
});
