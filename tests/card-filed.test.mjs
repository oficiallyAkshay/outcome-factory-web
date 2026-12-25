import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';
import { noCtx } from '../web/model/cells.js';

const at = 1000000;
const card = (stage, filed, now) => {
  const list = outcomes([{ id: 'A-1', title: 'Parent: pick the fixes', body: '## Done when\n- picks are filed', stage, filed, updated: at },
    { id: 'A-2', title: 'one', parent: 'A-1', stage: 'done', updated: at }], []);
  return cardModel(list[0], Object.fromEntries(list.map(o => [o.id, o])), { ctx: { ...noCtx(), now } });
};

test('a card names the new outcome it just filed, for a few seconds', () => {
  const one = [{ id: 'B-7', at }];
  assert.match(cardHtml(card('running', one, at + 5000)), /Filed new outcome B-7/);
  assert.match(cardHtml(card('running', [{ id: 'B-6', at: at - 1000 }, ...one], at + 5000)), /Filed B-7 and 1 more/);
  assert.doesNotMatch(cardHtml(card('running', one, at + 60000)), /Filed new outcome/);
});

test('a done card says how many new outcomes it filed', () => {
  assert.match(cardHtml(card('done', [{ id: 'B-6', at }, { id: 'B-7', at }], at + 60000)), /Filed 2 new outcomes/);
  assert.doesNotMatch(cardHtml(card('done', [], at)), /Filed/);
});
