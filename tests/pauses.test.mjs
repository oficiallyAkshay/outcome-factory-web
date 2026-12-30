// The factory pauses as the engine reports them: who, when and why for each, and `unknown` for a pause with no author.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pauseLines, pauseTitle, pauseListHtml, pauseDetailsHtml } from '../web/model/pauses.js';

const NOW = Date.parse('2026-12-28T20:00:00-05:00'), esc = s => String(s);
const three = [
  { way: 'owner', who: 'Outcome Factory app on this Mac', at: NOW - 36e5, why: 'Release freeze' },
  { way: 'guard', who: 'engine', at: NOW - 6e5, why: 'Three runs in a row failed' },
  { way: 'capacity', who: 'engine', at: NOW - 3e5, why: '' },
];

test('each pause names who, when and why; guard and capacity show too', () => {
  const ls = pauseLines(three, NOW);
  assert.deepEqual(ls.map(l => [l.label, l.who, l.why]), [['Manual', 'Outcome Factory app on this Mac', 'Release freeze'], ['Guard', 'engine', 'Three runs in a row failed'], ['Capacity', 'engine', '']]);
  assert.ok(ls.every(l => l.when), 'every pause has a time');
  assert.match(pauseTitle(three, NOW), /Guard pause · Who: engine · .* · Why: Three runs in a row failed/);
  assert.match(pauseListHtml(three, NOW, esc), /Factory paused · 3 reasons/);
});

test('a pause with no author reads unknown, one with no reason says so', () => {
  const [l] = pauseLines([{ way: 'owner', who: null, at: NOW, why: null }], NOW);
  assert.equal(l.who, 'unknown'); assert.equal(l.known, false);
  assert.match(l.line, /Who: unknown/); assert.match(l.line, /Why: No reason given/);
  assert.match(pauseListHtml([{ way: 'owner' }], NOW, esc), /class="pwho none"[^>]*>unknown</);
  assert.match(pauseDetailsHtml([{}], NOW, esc), /<details class="gpause"[^>]*><summary>/);
});
