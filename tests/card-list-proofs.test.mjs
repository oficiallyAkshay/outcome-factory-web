// The graph's step panel drawn from the ticket list (GET /api/tickets), the read the graph draws from: its check-ins and the day it was
// met, its next check (a clock time in Eastern, the event in words, due or running now), what its target counts (the line's own
// sentence), a line a review met with no check-in, and a list from an older engine that sends no check-ins.
// Live shape: tests/fixtures/proof-list-live.json, the engine's GET /api/tickets on a scratch engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outcomes } from '../web/model/outcomes.js';
import { withLineReads } from '../web/model/tickets.js';
import { stepPanelHtml } from '../web/card/step-panel.js';
import { cardModel } from './helpers/ctx.mjs';
import { tabs, answer, chart, values, notes, count, text } from './helpers/panel.mjs';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/proof-list-live.json', import.meta.url), 'utf8'));
const NOW = LIVE.now;
function cards(tickets = LIVE.tickets) {
  const by = Object.fromEntries(outcomes(tickets).map(o => [o.id, o]));
  return id => { const m = cardModel(by[id], by); return n => { const l = m.lines.find(x => x.n === n); return { l, h: stepPanelHtml(l, { tab: 'proof' }) }; }; };
}
const G = cards()('G');
test('met: the check-ins and the met day come from the list, and no next check', () => {
  const { l, h } = G(1);
  assert.deepEqual(chart(h)?.points.map(p => p.kind === 'unread' ? 'unread' : p.ok) ?? l.card.checkIns.map(c => c.kind === 'unread' ? 'unread' : c.value === true), ['unread', true]);
  assert.ok(notes(h).some(n => /^Met Dec \d+/.test(n)), notes(h).join('|'));
  assert.doesNotMatch(h, /Not checked yet|data-mode="soon"|pcheck:run/);
});

test('waiting on a clock: its next check is the scheduler\'s time', () => {
  const { l, h } = G(3);
  assert.equal(values(h).length, 4);
  assert.equal(count(h, /data-mode="soon"/), 1, 'the next check, once');
  assert.ok(h.includes(`data-since="${l.card.next.at}" data-mode="soon"`));
  assert.doesNotMatch(text(h), /anywhere/);
});

test('waiting on an event: the next check names the event in words, the goal is the step\'s own sentence, and the event shows once', () => {
  const { h } = G(2);
  assert.equal(count(text(h), /When Checkout opens in under 2 seconds is met/), 1);
  assert.match(h, /<span class="lc-say">An audit of every proof in every work stream finds 0 faults: fields complete, source reachable\.<\/span>/, 'the line\'s own sentence, without its After row');
  assert.doesNotMatch(h, /After:|data-mode="soon"/);
  assert.doesNotMatch(text(h), /node scripts/, 'the source stays out');
  assert.deepEqual(chart(h).points.map(p => [p.v, p.ok]), [[10, false]]);
});

test('due now and waiting for a turn say so', () => {
  assert.match(G(4).h, /data-mode="soon"/, 'a time that has passed reads as due now (ui/time.js)');
  assert.match(cards()('H')(1).h, /Queued/, 'the engine of this fixture gives a check no phase');
});

test('met by a review: it says so, with the day, never "one check-in" or "No check-in yet"', () => {
  const { h } = G(5);
  assert.equal(answer(h), 'Met by a review');
  assert.ok(notes(h).includes('Met Dec 21, 9:00 AM') || notes(h).some(n => n.startsWith('Met Dec 21')), notes(h).join('|'));
  assert.equal(tabs(h)[0][2], 'No tickets');
  assert.doesNotMatch(h, /one check-in|No check-in yet|pcheck:run/);
});

test('an older engine that sends no check-ins: the panel does not claim there are none', () => {
  const old = LIVE.tickets.map(t => ({ ...t, lines: t.lines.map(({ typedProof: _t, nextCheck: _n, ...l }) => l) }));
  const O = cards(old)('G');
  for (const n of [1, 2, 3, 5]) assert.doesNotMatch(O(n).h, /No check-in yet|one check-in|Not checked|No check yet|first check/, `line ${n}`);
  assert.equal(answer(O(5).h), 'Met');
  assert.ok(notes(O(5).h).some(n => n.startsWith('Met Dec 21')), 'a met line still has its day');
  // A ticket read the page made keeps its check-ins on such a line; a list that sends them keeps its own.
  const one = { G: { lines: LIVE.tickets[0].lines } };
  assert.equal(values(cards(withLineReads(old, one))('G')(3).h).length, 4);
  const newer = { G: { lines: LIVE.tickets[0].lines.map(l => (l.typedProof ? { ...l, typedProof: { ...l.typedProof, checkIns: [] } } : l)) } };
  assert.equal(values(cards(withLineReads(LIVE.tickets, newer))('G')(3).h).length, 4, 'the list\'s check-ins win');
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
const shown = tickets => { const by = Object.fromEntries(outcomes(tickets).map(o => [o.id, o])); const l = cardModel(by.G, by).lines.find(x => x.n === 3); return { l, h: stepPanelHtml(l, { tab: 'proof' }) }; };
const merged = (list, detail) => shown(withLineReads(list, { G: detail[0] }));
const MIN = { comparison: '<=', number: 5, unit: 'minutes' };
const good = h => notes(h).filter(n => /Good since|stays good/.test(n));

test('a full read then a list poll of the newest 7: the same panel', () => {
  for (const [target, v] of [[MIN, 3], ['yes', true]]) {
    const spec = hourly(target), all = checks(11, v), full = shown(read(spec, all)), polled = merged(read(spec, all.slice(-7)), read(spec, all));
    assert.equal(chart(full.h).points.length, 11);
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
  assert.equal(chart(h).points.length, 11, 'every reading is still shown');
});

test('a cut list with no full read says earlier readings are not shown, and since when it is good stays', () => {
  for (const [target, v] of [[MIN, 3], ['yes', true]]) {
    const spec = hourly(target), all = checks(11, v), cut = shown(read(spec, all.slice(-7))), full = shown(read(spec, all));
    assert.ok(chart(cut.h).cutSince != null);
    assert.match(cut.h, /Earlier readings are not shown/);
    assert.equal(chart(full.h).cutSince, undefined);
    assert.deepEqual(good(cut.h), good(full.h));
    assert.equal(good(cut.h).length, 2);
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
