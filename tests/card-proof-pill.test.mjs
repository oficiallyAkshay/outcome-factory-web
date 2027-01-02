// A watched proof on the outcome card: the fingerprint and the time left to its next check stand in one pill. A check that runs keeps the
// fingerprint inside its ring, and every line of the card starts its words in the same column.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardHtml } from '../web/card/view.js';
import { cardModel } from '../web/model/card.js';
import { outcomes } from '../web/model/outcomes.js';
import { timeText } from '../web/ui/time.js';

const AT = Date.parse('2026-12-28T23:47:00Z'), MIN = 60_000;
const typed = (state, next) => ({ proof: { target: 'yes' }, typedProof: { proof: { target: 'yes' }, state, lock: { locked: state === 'locked', waitsFor: 0 }, checkIns: [], next } });
const card = recs => {
  const lines = recs.map((r, i) => ({ line: i + 1, text: `Line ${i + 1}`, state: 'open', parents: [], ...r }));
  const by = Object.fromEntries(outcomes([{ id: 'P', parent: null, stage: 'ready', title: 'P', updated: 1, body: `Done when\n${lines.map(l => `- ${l.text}`).join('\n')}\n`, lines }]).map(o => [o.id, o]));
  return cardHtml(cardModel(by.P, by));
};
const row = h => h.match(/<div class="oc-row[\s\S]*?<span class="lb">/)[0];

test('a proof with a known next check wears the pill: its fingerprint, then the time left', () => {
  for (const kind of ['clock', 'daily', 'due']) {
    const h = card([typed('waiting', { kind, at: AT })]);
    assert.match(row(h), new RegExp(`<span class="oc-pill"><span class="oc-fp fp-wait"[^>]*><svg[\\s\\S]*</svg></span><span class="tm" data-since="${AT}" data-mode="left"></span></span>`), kind);
    assert.match(h, /class="oc-rows pills/);
  }
});

test('the time is minutes, then hours, then days, and says due once it has passed', () => {
  assert.deepEqual([43, 9 * 60, 3 * 1440, 0, -5].map(m => timeText(AT, 'left', AT - m * MIN)), ['43m', '9h', '3d', 'due', 'due']);
});

test('a check that runs or is in line keeps the fingerprint inside its ring, with no pill', () => {
  for (const [phase, ring] of [['running', 'run'], ['queued', 'queue']]) {
    const r = row(card([typed('waiting', { kind: 'running', phase, at: AT })]));
    assert.match(r, new RegExp(`class="oc-fp ${ring} fp-wait"[^>]*><svg[^>]*>[\\s\\S]*?M12 10a2 2 0 0 0-2 2[\\s\\S]*class="lx-ring"`), phase);
    assert.doesNotMatch(r, /oc-pill/);
  }
});

test('no pill for a proof that waits for an event, is locked, met or not met, nor for a line with no proof', () => {
  const h = card([typed('waiting', { kind: 'event', at: AT }), typed('waiting', null), typed('locked', { kind: 'clock', at: AT }), typed('met', { kind: 'clock', at: AT }), typed('not met', { kind: 'clock', at: AT }), {}]);
  assert.doesNotMatch(h, /oc-pill|oc-rows pills/);
});

test('one pill gives every line of the card the same mark column', () => {
  assert.match(card([typed('waiting', { kind: 'clock', at: AT }), {}]), /class="oc-rows pills/);
  assert.match(readFileSync(new URL('../web/card.css', import.meta.url), 'utf8'), /\.oc-rows\.pills \.oc-row:not\(\.loose\) \{ grid-template-columns:62px /);
});

test('no countdown while a ticket under the line is open', () => {
  const open = typed('waiting', { kind: 'clock', at: AT });
  open.typedProof.lock.waitsFor = 2;
  assert.doesNotMatch(card([open]), /oc-pill|oc-rows pills/);
});

test('a list of waiting pills gives its mark column the width of its widest pill', () => {
  const css = readFileSync(new URL('../web/step-panel.css', import.meta.url), 'utf8');
  assert.match(css, /\.oc-rows:has\(\.oc-wt\) \.oc-row:not\(\.loose\)\{grid-template-columns:var\(--mark-w\) /);
  assert.deepEqual([...css.matchAll(/^\.oc-rows:has\(\.oc-wt[^{]*\{--mark-w:(\d+)px\}/gm)].map(m => +m[1]), [44, 64, 92], 'one cell, two, then three or a count');
});
