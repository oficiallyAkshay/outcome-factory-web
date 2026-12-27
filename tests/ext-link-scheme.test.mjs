// Only web addresses from engine data open: a javascript: or file: address is shown as text and never linked or opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ciHtml } from '../web/views/sheet.js';
import { paneModel } from '../web/model/pane.js';

test('the sheet links an https address', () => {
  assert.match(ciHtml({ pr: 7, url: 'https://example.com/pull/7', state: 'open' }), /<a href="https:\/\/example\.com\/pull\/7"/);
});
test('the sheet never links a javascript: or file: address', () => {
  for (const url of ['javascript:alert(1)', 'JavaScript:alert(1)', ' file:///etc/passwd', 'data:text/html,x']) {
    const h = ciHtml({ pr: 7, url, state: 'open', checks: [{ name: 'lint', url, state: 'fail' }] });
    assert.ok(!/<a /.test(h), url);
    assert.ok(h.includes('#7') && h.includes('lint'));
  }
});
test('the Mac link policies open only http and https', () => {
  for (const f of ['mac/main.swift', 'mac/onboarding.swift']) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    const line = src.split('\n').find(l => l.includes('.linkActivated'));
    assert.ok(line, f);
    assert.match(line, /scheme == "https" \|\| u\.scheme == "http"/, f);
  }
});
test('the pane offers no pull request button for a javascript: or file: address', () => {
  for (const url of ['javascript:alert(1)', ' JavaScript:alert(1)', 'file:///etc/passwd']) {
    const a = paneModel({ id: 'T-1', stage: 'done', entries: [] }, { ci: { pr: 7, url, state: 'merged' } }).action;
    assert.equal(a, null, url);
  }
  const ok = paneModel({ id: 'T-1', stage: 'done', entries: [] }, { ci: { pr: 7, url: 'https://example.com/pull/7', state: 'merged' } }).action;
  assert.equal(ok.href, 'https://example.com/pull/7');
});
