import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardHtml } from '../web/card/view.js';

test('a done child row is one check before its title: no cells and no word', () => {
  const kid = { id: 'C', title: 'Fix it', done: true, word: 'Done', cells: [{ id: 'k', c: 'd', title: 't' }], q: 0 };
  const html = cardHtml({ id: 'P', title: 'Parent', kids: [kid], fy: [] });
  const row = html.slice(html.indexOf('data-kid-id="C"'));
  assert.match(row, /<span class="oc-met" role="img" aria-label="Done">[\s\S]*?<\/span><span class="kt">Fix it/);
  assert.doesNotMatch(row, /class="tks"|class="kw/);
});

test('a child row that is not done has the ring before its title, and keeps its cells and word on the right', () => {
  const kid = { id: 'C', title: 'Fix it', done: false, word: 'Ready', cells: [{ id: 'k', c: 'n', title: 't' }], q: 0 };
  const html = cardHtml({ id: 'P', title: 'Parent', kids: [kid], fy: [] });
  assert.match(html, /<span class="oc-ring" role="img" aria-label="Not done yet"><\/span><span class="kt">Fix it<\/span><span class="kw">Ready<\/span><\/a><span class="tks">/);
});
