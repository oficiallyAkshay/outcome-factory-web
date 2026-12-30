// Done reports read for finished outcomes are bounded: a window open for days does not keep every one it ever opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { trimReports, REPORT_KEEP } from '../web/ctl/reports.js';

test('only the newest reports stay, and the one on screen is never dropped', () => {
  S.reports = {}; S.reportOpen = 'o0';
  for (let i = 0; i < 40; i++) { S.reports[`o${i}`] = { state: 'ok', data: { text: 'x'.repeat(1000) } }; trimReports(`o${i}`); }
  const ids = Object.keys(S.reports);
  assert.ok(ids.length <= REPORT_KEEP + 1, `kept ${ids.length}`);
  assert.ok(ids.includes('o0') && ids.includes('o39'));
  assert.ok(!ids.includes('o5'));
});
