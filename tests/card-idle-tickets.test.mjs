import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, parent, extra = {}) => ticketRow(id, parent, 'ready', { blockers: [], ...extra });

test('an idle card has no row of cells of its own; every ticket is on a line, which opens on hover', () => {
  const ts = [T('P', null, { body: 'Done when\n- first thing\n- second thing\n' }), T('a', 'P', { line: 1 }), T('b', 'P')];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const html = cardHtml(cardModel(by.P, by));
  assert.doesNotMatch(html, /oc-own/);
  const before = html.slice(0, html.indexOf('<div class="oc-rows'));
  assert.doesNotMatch(before, /data-tk=/, 'no cell above the lines');
  for (const id of ['a', 'b']) assert.match(html, new RegExp(`data-tk="${id}"`));
});
