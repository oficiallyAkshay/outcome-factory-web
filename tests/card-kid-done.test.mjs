import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardHtml } from '../web/card/view.js';

test('a done child row is one check: no cells and no word', () => {
  const kid = { id: 'C', title: 'Fix it', done: true, word: 'Done', cells: [{ id: 'k', c: 'd', title: 't' }], q: 0 };
  const html = cardHtml({ id: 'P', title: 'Parent', kids: [kid], fy: [] });
  const row = html.slice(html.indexOf('data-kid-id="C"'));
  assert.match(row, /class="kdone"/);
  assert.doesNotMatch(row, /class="tks"|class="kw/);
});
