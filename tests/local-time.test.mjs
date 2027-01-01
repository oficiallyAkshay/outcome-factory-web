process.env.TZ = 'America/New_York'; // before any Date is made: the reader's own zone
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';
import { localTimes, localHtml, localClock, engineTime } from '../web/model/local-time.js';
import { cellRows, drawCells } from '../web/slot-cells.js';

const NOW = new Date('2026-12-28T17:40:00Z'), say = s => localTimes(s, NOW);

test('a UTC moment in any of the words the engine, a ticket or an agent uses reads in the local time zone', () => {
  assert.equal(say('takes no new run until 2026-12-28 17:56 UTC: at capacity'), 'takes no new run until Dec 28, 12:56 PM: at capacity');
  assert.equal(say('Watching until 2027-12-12 23:59 UTC'), 'Watching until Dec 12, 2027, 6:59 PM');
  assert.equal(say('runs its step again at 17:56 UTC after a failure'), 'runs its step again at 12:56 PM after a failure');
  assert.equal(say('On 2026-12-28 at 17:46 UTC, the rule'), 'On Dec 28, 12:46 PM, the rule');
  assert.equal(say('merged 2026-12-28T17:37:23.442Z. This'), 'merged Dec 28, 12:37 PM. This');
  assert.equal(say('2026-12-28 02:10 UTC'), 'Dec 27, 9:10 PM', 'the day moves with the hour');
  assert.equal(say('2026-07-01 17:00 UTC'), 'Jul 1, 1:00 PM', 'summer time');
});

test('a range and a list turn every time in them, not only the one beside UTC', () => {
  assert.equal(say('(09:05 UTC), (10:05 UTC and 11:05 UTC)'), '(4:05 AM), (5:05 AM and 6:05 AM)');
  assert.equal(say('at 14:00 to 16:30 UTC on 2026-12-27. Each'), 'at 9:00 AM to 11:30 AM on Dec 27. Each');
  assert.equal(say('(2026-12-26 10:00 to 2026-12-28 10:00 UTC)'), '(Dec 26, 5:00 AM to Dec 28, 5:00 AM)');
  assert.equal(say('on 2026-12-27, 08:00 to 09:00 UTC, each'), 'on Dec 27, 3:00 AM to 4:00 AM, each');
});

test('what is no UTC time stays as it is', () => {
  for (const s of ['', 'OUTCOME 12:30', 'every day at 9:00 AM', 'pr 12 at 99:99 UTC', 'UTC', '17:56 UTC+2', 'v1.2.3Z', '2026-12-28']) assert.equal(say(s), s);
  assert.equal(localTimes(null), '');
});

test('in markup the text, a hover and a label turn; a field a person edits, code, a link and data stay', () => {
  const t = '2026-12-28 17:56 UTC', l = 'Dec 28, 12:56 PM';
  assert.equal(localHtml(`<b title="until ${t}" data-why="${t}" aria-label='${t}'>${t}</b>`, NOW), `<b title="until ${l}" data-why="${t}" aria-label='${l}'>${l}</b>`);
  for (const s of [`<textarea rows="2">${t}</textarea>`, `<code>${t}</code>`, `<input value="${t}">`, `<a href="/x?at=${t}">x</a>`]) assert.equal(localHtml(s, NOW), s);
});

test("the header's list of cells and its hovers show no UTC", () => {
  const { document } = makeDom(), old = globalThis.document, realNow = Date.now; globalThis.document = document; Date.now = () => +NOW; // the page reads the clock: pin it so the year does not show
  try {
    const host = document.createElement('div'), why = 'the other machine takes no new run until 2026-12-28 17:56 UTC: at capacity';
    drawCells(host, cellRows({ local: [null], remote: [null], free: [{ kind: 'remote', code: 'machine-down', why }], waiting: [{ ticket: 'A-1', title: 'Fix', why: 'Watching until 2026-12-28 20:59 UTC' }] }, +NOW));
    const all = host.textContent + host.querySelectorAll('.tb-cell').map(c => c.title).join(' ');
    assert.doesNotMatch(all, /UTC/); assert.match(all, /until Dec 28, 12:56 PM: at capacity/); assert.match(all, /3:59 PM/);
  } finally { globalThis.document = old; Date.now = realNow; }
});

test("a time in the engine's words is read in both forms: UTC, and the engine's own zone", () => {
  const at = (words, now = +NOW) => { const t = engineTime(words, 'at ', now); return t == null ? null : new Date(t).toISOString().slice(0, 16); };
  assert.equal(at('at 2026-12-29 17:14 UTC'), '2026-12-29T17:14');
  assert.equal(at('at 2026-12-29 17:14'), '2026-12-29T17:14', 'a date with no zone word is UTC');
  assert.equal(at('at 18:14 UTC'), '2026-12-28T18:14');
  assert.equal(at('at 12:14 PM on 29 Dec'), '2026-12-29T17:14');
  assert.equal(at('at 1:14 PM.'), '2026-12-28T18:14', 'no day: today');
  assert.equal(at('at 12:05 AM on 2 Jan 2027'), '2027-01-02T05:05');
  assert.equal(at('at 12:05 PM on 1 Jul'), '2026-07-01T16:05', 'summer time');
  assert.equal(at('at 11:50 PM', Date.parse('2026-12-29T05:05:00Z')), '2026-12-29T04:50', 'written before midnight, read after it');
  assert.equal(at('at 00:10 UTC', Date.parse('2026-12-28T23:00:00Z')), '2026-12-29T00:10', 'an older engine past its midnight');
  for (const words of ['at 17:14', 'at noon', 'at 12:14', '', null]) assert.equal(at(words), null, String(words));
});

test('a time the page words itself is in the same style, with the day when it is not today', () => {
  assert.equal(localClock(Date.parse('2026-12-28T17:56:00Z'), NOW), '12:56 PM');
  assert.equal(localClock(Date.parse('2026-12-29T17:56:00Z'), NOW), 'Dec 29, 12:56 PM');
});
