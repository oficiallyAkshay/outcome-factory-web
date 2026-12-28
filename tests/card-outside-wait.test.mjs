// A card says in one line what its waiting ticket waits for in another outcome: the ticket's id (a link that opens it), and
// "Waits for your answer" when that ticket has an open question. It reads the blockers the engine already records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { noCtx } from '../web/model/cells.js';
import { cardHtml } from '../web/card/view.js';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, parent, stage, extra = {}) => ticketRow(id, parent, stage, { lane: 'main', ...extra });
const ts = [T('A', null, 'ready', { body: 'Done when\n- one\n' }), T('A-1', 'A', 'ready', { line: 1, blockers: ['B-1'], title: 'Needs the other' }),
  T('A-2', 'A', 'ready', { line: 1, blockers: ['A-1'] }),
  T('B', null, 'ready', { body: 'Done when\n- two\n' }), T('B-1', 'B', 'ready', { line: 1, title: 'Other stream ticket' })];
const mk = list => Object.fromEntries(outcomes(list, { runs: [] }).map(o => [o.id, o]));
const line = (ctx, list = ts) => { const by = mk(list), m = cardModel(by.A, by, { ctx: { ...noCtx(), ...ctx } }); return { m, h: cardHtml(m) }; };

test('the card names the ticket of another outcome that its ticket waits on, and links to it', () => {
  const { m, h } = line({});
  assert.deepEqual(m.outside.map(x => x.id), ['B-1']);
  assert.equal(m.outside[0].asks, false);
  assert.match(h, /<div class="oc-out"[^>]*>.*Waits on <a [^>]*href="[^"]*"[^>]*data-oc-go[^>]*>B-1<\/a>/);
  assert.doesNotMatch(h, /Waits for your answer/);
  assert.doesNotMatch(h, /oc-out[^>]*>[^<]*<[^>]*>A-1</, 'a wait inside the same outcome is not named');
});

test('the card says it waits for your answer when that ticket has an open question', () => {
  const { m, h } = line({ asking: new Set(['B-1']) }, ts.map(t => (t.id === 'B-1' ? { ...t, stage: 'waiting' } : t)));
  assert.equal(m.outside[0].asks, true);
  assert.match(h, /B-1<\/a>[^<]*<b>Waits for your answer/);
});
