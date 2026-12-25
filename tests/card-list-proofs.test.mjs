// The graph's line card drawn from the ticket list (GET /api/tickets), the read the graph draws from: its check-ins and the day it was
// met, its next check (a clock time in Eastern, the event in words, due or running now), what its target counts (the line's own
// sentence), a line a review met with no check-in, and a list from an older engine that sends no check-ins.
// Live shape: tests/fixtures/proof-list-live.json, the engine's GET /api/tickets on a scratch engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outcomes } from '../web/model/outcomes.js';
import { withLineReads } from '../web/model/tickets.js';
import { lineCardHtml } from '../web/card/view.js';
import { cardModel } from './helpers/ctx.mjs';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/proof-list-live.json', import.meta.url), 'utf8'));
const NOW = LIVE.now;
function cards(tickets = LIVE.tickets) {
  const by = Object.fromEntries(outcomes(tickets).map(o => [o.id, o]));
  return id => { const m = cardModel(by[id], by); return n => { const l = m.lines.find(x => x.n === n); return { l, h: lineCardHtml(l, NOW) }; }; };
}
const G = cards()('G');
const track = h => [...h.matchAll(/<button type="button" role="tab" class="lc-sg[a-z ]*"[^>]*><b>([^<]+)<\/b>([^<]*)<\/button>/g)].map(x => [x[1], x[2]]);
const cells = h => [...h.matchAll(/<span class="lc-c ([a-z]+)"><i>([^<]*)<\/i><em>([^<]*)<\/em><\/span>/g)].map(x => [x[1], x[2], x[3]]);
const points = h => [...h.matchAll(/<span class="lc-pt[ "]/g)];
const next = h => [...h.matchAll(/<span class="lc-c due"><i>([^<]+)<\/i>|<span class="lc-nx">Next check ([^<]+)<\/span>|<span>next in ([^<]+)<\/span>/g)].map(x => x[1] ?? x[2] ?? x[3]);
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('met: the check-ins and the met day come from the list, and no next check', () => {
  const { h } = G(1);
  assert.deepEqual(cells(h).map(c => [c[0], c[1]]), [['un', 'unread'], ['ok', 'yes']]);
  assert.match(h, /ago</, 'the cells say how old, not the day');
  assert.doesNotMatch(h, /No check-in yet|Next check/);
});

test('waiting on a clock: its next check is the scheduler\'s time in Eastern', () => {
  const { h } = G(3);
  assert.equal(points(h).length, 4);
  assert.match(text(h), /Next check at [A-Z][a-z]{2} \d+, \d+:\d\d (AM|PM)/, 'the next check in Eastern, once'); assert.doesNotMatch(text(h), /next in/);
  assert.doesNotMatch(text(h), /daily at|anywhere/, 'the wait says when');
});

test('waiting on an event: the next check names the event in words, the target says what it counts, and the event shows once', () => {
  const { h } = G(2);
  assert.deepEqual(next(h), ['when Checkout opens in under 2 seconds is met']);
  assert.match(h, /Goal:<\/span> <b class="lc-big">0<\/b>[\s\S]*<span class="lc-what">An audit of every proof in every work stream finds 0 faults: fields complete, source reachable\.<\/span>/, 'the line\'s own sentence, without its After row');
  assert.doesNotMatch(h, /After:|when the proof it waits for is met/);
  assert.doesNotMatch(text(h), /node scripts/, 'the source stays out');
  assert.deepEqual(cells(h), [['no', '10', '2h ago'], ['due', '', '']]);
});

test('due now and running now say so', () => {
  assert.deepEqual(next(G(4).h), ['now']);
  assert.match(G(4).h, /lc-c due/, 'the engine sent its check-ins: none');
  assert.deepEqual(next(cards()('H')(1).h), ['now']);
});

test('met by a review: it says so, with the day, never "one check-in" or "No check-in yet"', () => {
  const { h } = G(5);
  assert.deepEqual(track(h), [['Build', 'no tickets'], ['Prove', 'met Dec 21, by a review']]);
  assert.doesNotMatch(h, /one check-in|No check-in yet|Check-ins|Next check/);
});

test('an older engine that sends no check-ins: the card does not claim there are none', () => {
  const old = LIVE.tickets.map(t => ({ ...t, lines: t.lines.map(({ typedProof: _t, nextCheck: _n, ...l }) => l) }));
  const O = cards(old)('G');
  for (const n of [1, 2, 3, 5]) assert.doesNotMatch(O(n).h, /No check-in yet|one check-in/, `line ${n}`);
  assert.deepEqual(track(O(5).h).at(-1), ['Prove', 'met Dec 21, proved'], 'a met line still has its day, on the Prove tab');
  // A ticket read the page made keeps its check-ins on such a line; a list that sends them keeps its own.
  const one = { G: { lines: LIVE.tickets[0].lines } };
  assert.equal(points(cards(withLineReads(old, one))('G')(3).h).length, 4);
  const newer = { G: { lines: LIVE.tickets[0].lines.map(l => (l.typedProof ? { ...l, typedProof: { ...l.typedProof, checkIns: [] } } : l)) } };
  assert.equal(points(cards(withLineReads(LIVE.tickets, newer))('G')(3).h).length, 4, 'the list\'s check-ins win');
});

// The list cuts a line's check-ins to the newest 7; the ticket's own read sends them all. A card is the same from either.
const HOUR = 3_600_000, FIRST = Date.parse('2026-12-21T00:02Z'), AT = FIRST + 10 * HOUR + 60_000;
const hourly = (target) => ({ target, window: { count: 24, unit: 'hours' }, trigger: { type: 'clock', every: 1, unit: 'hours' }, source: { type: 'command', command: 'x', read: 'its last line' }, readOn: 'anywhere' });
const checks = (n, value) => Array.from({ length: n }, (_, i) => ({ kind: 'value', value, made: FIRST + i * HOUR + 30_000, counts: true }));
function read(spec, checkIns, mark = {}, held = '00:02') {
  const t = structuredClone(LIVE.tickets[0]), l = t.lines[2];
  Object.assign(l, { proof: spec, state: 'wait', mark: { state: 'waiting', ...mark } });
  l.typedProof = { ...l.typedProof, proof: spec, state: 'waiting', reason: `held since 2026-12-21 ${held}, until 2026-12-22 ${held}`, lock: { locked: false, waitsFor: 0 }, checkIns, next: { kind: 'clock', at: AT + HOUR } };
  return [t, ...LIVE.tickets.slice(1)];
}
const shown = tickets => { const by = Object.fromEntries(outcomes(tickets).map(o => [o.id, o])); const l = cardModel(by.G, by).lines.find(x => x.n === 3); return { l, h: lineCardHtml(l, AT) }; };
const merged = (list, detail) => shown(withLineReads(list, { G: detail[0] }));
const MIN = { comparison: '<=', number: 5, unit: 'minutes' };
const ends = h => h.match(/ends ([^<]+)</)?.[1];

test('a full read then a list poll of the newest 7: the same count, dots and end', () => {
  for (const [target, v] of [[MIN, 3], ['yes', true]]) {
    const spec = hourly(target), all = checks(11, v), full = shown(read(spec, all)), polled = merged(read(spec, all.slice(-7)), read(spec, all));
    assert.match(text(full.h), /11 of 25 passes/);
    assert.equal(polled.h, full.h);
  }
});

test('check-ins the list has and the full read does not are appended', () => {
  const spec = hourly(MIN), all = checks(13, 3), detail = read(spec, all.slice(0, 11)), list = read(spec, all.slice(-7)), before = structuredClone([list, detail]);
  assert.equal(merged(list, detail).h, shown(read(spec, all)).h);
  assert.deepEqual([list, detail], before, 'neither read is changed');
  const twin = [all[0], { ...all[1], value: 4 }, { ...all[1] }, ...all.slice(2)];
  assert.equal(merged(read(spec, twin.slice(2)), read(spec, twin)).l.card.checkIns.length, twin.length, 'two made at one time both stay');
});

test('a restarted count: check-ins before mark.from stop counting', () => {
  const spec = hourly(MIN), all = checks(11, 3), mark = { from: all[2].made };
  const { h, l } = merged(read(spec, all.slice(-7), mark, '03:02'), read(spec, all));
  assert.deepEqual(l.card.checkIns.map(c => c.counts), all.map((_, i) => i > 2));
  assert.match(text(h), /8 of 25 passes/);
});

test('a cut list with no full read: 7+ passes, and the end from held since', () => {
  for (const [target, v] of [[MIN, 3], ['yes', true]]) {
    const spec = hourly(target), all = checks(11, v), cut = shown(read(spec, all.slice(-7))), full = shown(read(spec, all));
    assert.match(text(cut.h), /7\+ of 25 passes/);
    assert.equal(ends(cut.h), ends(full.h));
    if (v === true) assert.equal(cells(cut.h).filter(c => c[0] === 'due').length, 1, 'only the next pass is drawn');
  }
});

test('a page left open keeps every check-in across polls, and a hole between two reads never joins them', () => {
  const proof = { target: { comparison: '<=', number: 5, unit: 'minutes' }, window: { count: 2, unit: 'hours' }, trigger: { type: 'clock', every: 5, unit: 'minutes' } };
  const ins = (a, b) => Array.from({ length: b - a }, (_, i) => ({ kind: 'value', value: 2, made: (a + i) * 300_000, counts: true }));
  const row = xs => ({ id: 'P', lines: [{ line: 1, proof, typedProof: { proof, checkIns: xs } }] }), got = t => t[0].lines[0].typedProof.checkIns.map(c => c.made / 300_000);
  let shown = [row(ins(0, 10))];
  const detail = { P: shown[0] };
  for (let end = 11; end <= 30; end++) shown = withLineReads([row(ins(end - 7, end))], detail, shown);
  assert.deepEqual(got(shown), Array.from({ length: 30 }, (_, i) => i), 'the readings add up, with none lost or twice');
  assert.deepEqual(got(withLineReads([row(ins(40, 47))], detail, shown)), [40, 41, 42, 43, 44, 45, 46], 'after a sleep the list stays alone');
});
