// A running ticket that ends with the owner says so on its cell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';

const html = kid => {
  const k = { id: 'A-2', line: 1, ...kid }, head = { id: 'A-1', stage: 'ready' };
  return cardHtml(cardModel({ id: 'A-1', title: 'a', head, kids: [k], lines: [{ text: 'x', met: false }], live: [{ t: k, run: { started: 1 } }] }));
};

test('running and for his review carries the mark', () => {
  assert.match(html({ stage: 'running', roles: ['owner-review'] }), /class="c r[^"]* to-you"/);
});
test('plain running, to do and done do not', () => {
  assert.doesNotMatch(html({ stage: 'running' }), /to-you/);
  assert.doesNotMatch(html({ stage: 'ready', roles: ['owner-review'] }), /to-you/);
  assert.doesNotMatch(html({ stage: 'done', roles: ['owner-review'] }), /to-you/);
});
