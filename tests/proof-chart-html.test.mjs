process.env.TZ = 'America/New_York'; // the reader's own zone in these tests
// The markup of the step panel's charts (web/card/proof-chart.js chartHtml): the chart stands in data-pc with no clock in it, the host
// is the page's own island (data-own, so a redraw keeps the drawing), and cells, bars and lists are whole before any library loads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartHtml } from '../web/card/proof-chart.js';
import { amount } from '../web/card/proof-chart-parts.js';
import { briefText } from '../web/model/words.js';
import { FORMS, chart, pt, unread, d } from './helpers/charts.mjs';

const data = h => JSON.parse(h.match(/data-pc="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));

test('every form carries its chart in data-pc, with no now, and reads the same from one second to the next', async () => {
  for (const [k, c] of Object.entries(FORMS)) {
    const h = chartHtml(c, 'A step');
    assert.match(h, /class="pc-host" data-own /, k);
    assert.deepEqual(data(h), c, `${k}: the chart itself, nothing added`);
    await new Promise(r => setTimeout(r, 2));
    assert.equal(chartHtml(c, 'A step'), h, k);
    assert.match(h, k === 'list' ? /aria-label="A step\. 3 items"/ : /aria-label="A step\. \d readings?\. Use the left and right arrow keys/, k);
  }
  assert.equal(chartHtml(null, 'x'), '');
});

test('cells, bars and lists stand whole in the markup; an unread or cut reading is said as what it is', () => {
  const streak = chartHtml(FORMS.streak);
  assert.equal((streak.match(/<i class="/g) ?? []).length, 9, 'four items, five more for seven in a row');
  assert.match(streak, /class="miss" data-say="Run 42 • Failed"/);
  assert.equal((streak.match(/class="ok cur"/g) ?? []).length, 2, 'the run since the last failure');
  assert.match(chartHtml(FORMS.yesno), /class="gap" data-say="Unread • Dec 26, 9:00 AM • the page answered 503">\?/);
  assert.match(chartHtml(FORMS.yesno), /data-say="No • Dec 24, 9:00 AM • Failed"/);
  assert.match(chartHtml(FORMS.share), /width:94%[\s\S]*left:98%[\s\S]*Goal 98%/);
  assert.match(chartHtml(FORMS.change), />Before<[\s\S]*3\.4 s[\s\S]*>Now<[\s\S]*1\.2 s[\s\S]*Goal 1\.5 s/);
  assert.match(chartHtml({ ...FORMS.change, baseline: { value: 3.4, made: d(18), beforeWork: false } }), />First check</);
  assert.doesNotMatch(chartHtml({ ...FORMS.change, baseline: null }), /Before|First check/);
  const list = chartHtml(FORMS.list);
  assert.match(list, /href="https:\/\/example\.com\/run\/1"/);
  assert.equal(list.match(/2 more not shown/g).length, 1);
  assert.doesNotMatch(chartHtml({ ...FORMS.list, items: [{ name: '<b>', ok: true, url: 'javascript:alert(1)' }] }), /href=|<b>/);
  assert.match(chartHtml(chart('share', [pt(20, 90), unread(21)])), /Newest reading: Unread • Dec 21, 9:00 AM • the page answered 503/);
  // Only unread: the frame and its goal stay, and the panel's own note says why.
  assert.match(chartHtml(chart('fall', [unread(21)])), /No reading yet\. Goal/);
  assert.match(chartHtml(chart('fall', [])), /No reading yet/);
  assert.match(chartHtml({ ...FORMS.fall, cutSince: d(12) }), /Earlier readings are not shown/);
});

test('a yes or no with one answer has no picture; a list with no items invents none', () => {
  assert.equal(chartHtml(chart('yesno', [pt(20, false)])), '');
  assert.match(chartHtml(chart('yesno', [])), /No reading yet\./);
  assert.match(chartHtml(chart('yesno', [unread(20)])), /the page answered 503/);
  for (const form of ['list', 'streak']) {
    const bare = chartHtml(chart(form, [pt(20, 3), pt(21, 2)]));
    assert.match(bare, /pc-wait/, form);
    assert.doesNotMatch(bare, /lx-steps|lx-days/, form);
  }
  assert.doesNotMatch(chartHtml(FORMS.list), /tabindex|arrow keys/);
});

test('a value is said with its unit', () => {
  assert.deepEqual([amount(16, 'files left'), amount(41, 'seconds'), amount(94, 'percent'), amount(2048, 'bytes'), amount(5, 'count'), amount(true)], ['16 files left', '41 s', '94%', '2 KB', '5', 'Yes']);
  assert.deepEqual([amount(158.75498944444445, 'hours'), amount(7.891234, 'hours'), amount(99.95, 'percent'), amount(1234, 'count'), amount(1234.5678, 'count')], ['159 h', '7.89 h', '99.95%', '1234', '1235']);
  assert.deepEqual(['7.780043000', '7.780043 h', '1.6 s', '12 of 14', '1.2.3456', 'v2', null].map(briefText), ['7.78', '7.78 h', '1.6 s', '12 of 14', '1.2.3456', 'v2', null], 'a value that is text, in a proof row');
});

test('a yes or no chart draws at most 3 manual readings and keeps the counted ones', () => {
  const ps = [pt(10, 1, true, { kind: 'ok' }), ...[11, 12, 13, 14, 15].map(n => pt(n, 1, true, { kind: 'ok', manual: true })), pt(16, 0, false, { kind: 'miss' })];
  const h = chartHtml(chart('yesno', ps, { goal: { comparison: '=', number: null, unit: null }, unit: '' }));
  assert.equal((h.match(/You asked/g) ?? []).length, 3);
  assert.equal((h.match(/<i class="/g) ?? []).length, 5, 'one counted, three manual, one counted');
});
