import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardHtml } from '../web/card/view.js';

test('a card with every child done still shows its own open ticket', () => {
  const kids = [{ id: 'C', title: 'Fix it', done: true, cells: [], q: 0 }];
  const card = c => cardHtml({ id: 'P', title: 'Parent', kids, fy: [], lines: [{ text: 'Its own tickets', cells: [{ id: 'k', c, title: 't' }] }] });
  assert.match(card('g'), /oc-rows oc-lines due/);
  assert.doesNotMatch(card('d'), /oc-lines due/);
  assert.match(readFileSync(new URL('../web/card.css', import.meta.url), 'utf8'), /\.oc-rows\.oc-lines\.due:not\(\.kids\) \{ display:grid; position:static/);
});
