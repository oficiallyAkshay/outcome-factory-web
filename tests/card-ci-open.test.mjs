// A card with work on CI or GitHub stays open like a running one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';

const out = stage => ({ id: 'A-1', title: 'a', head: { id: 'A-1', stage: 'ready' }, kids: [{ id: 'A-2', stage, line: 1, why: 'waits for checks on pull request 12', explain: 'waits for checks on pull request 12' }], lines: [{ text: 'x', met: false }], live: [] });
const html = (stage, ctx) => cardHtml(cardModel(out(stage), {}, ctx ? { ctx } : {}));
const ctx = (o = {}) => ({ asking: new Set(), reading: new Map(), paused: false, ...o });
const cls = h => h.match(/^<div class="(oc[^"]*)"/)[1].split(' ');

test('a merge or a check marks the card ci', () => {
  assert.ok(cls(html('held', ctx())).includes('ci'));
  assert.ok(cls(html('waiting', ctx())).includes('ci'));
});
test('idle, asking or paused work does not', () => {
  assert.ok(!cls(html('ready', ctx())).includes('ci'));
  assert.ok(!cls(html('waiting', ctx({ asking: new Set(['A-2']) }))).includes('ci'));
  assert.ok(!cls(html('held', ctx({ paused: true }))).includes('ci'));
});
test('the CSS closes lines only on a card that is not ci', () => {
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  assert.equal(css.match(/:not\(\.run\)(?!:not\(\.ci\))/g), null);
});

// An outcome that waits for proof (every ticket done, a Done-when line not yet met) opens by itself, as data, so a reload keeps it
// open; it closes to the short card once every line is met.
const proofOut = (met, stage = 'done') => ({ id: 'P-1', title: 'p', head: { id: 'P-1', stage: 'ready' }, kids: [{ id: 'P-2', stage, line: 1 }, { id: 'P-3', stage: 'done', line: 2 }], lines: [{ text: 'x', met: true }, { text: 'y', met }], live: [] });
const proofCls = (met, stage) => cls(cardHtml(cardModel(proofOut(met, stage), {}, { ctx: ctx() })));
test('an outcome that waits for proof shows its lines without a click', () => {
  assert.ok(proofCls(false).includes('ci'), 'all tickets done, one line unproven: open');
  assert.ok(!proofCls(true).includes('ci'), 'every line met: the short card');
  assert.ok(!proofCls(false, 'ready').includes('ci'), 'a ticket still to do: not waiting for proof');
});
