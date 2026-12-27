import test from 'node:test';
import assert from 'node:assert/strict';
import { soonHtml } from '../web/views/new.js';
import { soonPrompt } from '../web/model/prompt.js';

test('New outcome offers two prompts, neither shown', () => {
  const html = soonHtml();
  assert.doesNotMatch(html, /under construction|still|for now/i, 'no unfinished wording');
  assert.match(html, />Compound outcome<[^]*>Outcome</, 'outcomes sit indented under the compound outcome');
  assert.doesNotMatch(html, /No ticket yet|Done when|Tickets/);
  assert.match(html, /data-act="copyprompt:direct"/);
  assert.match(html, /data-act="promptmenu"/);
  assert.match(soonHtml({ menu: true }), /data-act="peekprompt:direct"[^]*data-act="copyprompt:linear"/, 'the chevron opens the other ways');
  assert.match(html, /until the outcome is done/);
  assert.match(soonHtml({ peek: 'linear' }), /role="dialog"[^]*Parent: /, 'a prompt can be read on request');
  assert.doesNotMatch(html, /## Done when/);
  for (const to of ['direct', 'linear']) for (const part of ['questions', '## Done when', '## Constraints']) assert.ok(soonPrompt(to).includes(part), part);
  assert.ok(soonPrompt('direct').includes('/api/goals'));
  assert.ok(soonPrompt('linear').includes('"Parent: <title>"'));
  assert.ok(!soonPrompt('linear').includes('/api/goals'));
  assert.ok(soonPrompt('direct', 'Dark mode').includes('My goal: Dark mode'));
  assert.match(soonHtml({ copied: 'linear' }), /Copied/);
});
