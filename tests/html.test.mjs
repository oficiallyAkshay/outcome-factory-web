import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc } from '../web/ui/html.js';
import { plural, cap, clock, dayLabel, weekdayDay, wsName, nameStreams } from '../web/model/words.js';
import { makeHash, parseHash } from '../web/model/route.js';
import { normalizeLanes } from '../web/model/lanes.js';

test('esc escapes the five characters that break markup, in either quote style', () => {
  assert.equal(esc(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(0), '0');
});

test('plural, cap', () => {
  assert.equal(plural(1, 'answer'), '1 answer');
  assert.equal(plural(2, 'answer'), '2 answers');
  assert.equal(plural(0, 'reply', 'replies'), '0 replies');
  assert.equal(cap('hello'), 'Hello');
  assert.equal(cap(''), '');
  assert.equal(cap(null), '');
});

test('clock and the day words', () => {
  const at = new Date(2026, 11, 9, 15, 5).getTime();
  assert.match(clock(at), /^3:05\sPM$/);
  assert.equal(dayLabel(at, at + 1000), 'Today');
  assert.equal(dayLabel(at, at + 864e5), 'Yesterday');
  assert.match(dayLabel(at, at + 5 * 864e5), /^Wednesday, Dec 9$/);
  assert.equal(weekdayDay(at), 'Wed 9');
});

test('one workstream name function', () => {
  assert.equal(wsName('open-source'), 'Open Source');
  assert.equal(wsName(null), '');
});

test('a work stream shows the name the owner gave it, and the one made from its id when that name is cleared', () => {
  const read = name => nameStreams(normalizeLanes({ key: 'repo', lanes: [{ id: 'S-V2', name, values: [], slots: 1 }, { id: 'open-source', values: [], slots: 1 }] }).cfg.lanes);
  read(' The Open Source Factory ');
  assert.equal(wsName('S-V2'), 'The Open Source Factory');
  assert.equal(wsName('open-source'), 'Open Source');
  read('');
  assert.equal(wsName('S-V2'), 'S V2');
});

test('the graph and card links round-trip through makeHash and parseHash', () => {
  const h = makeHash({ view: 'graph', ws: 'alpha', ticket: 'N1' });
  assert.equal(h, '#/graph/@alpha/~/N1');
  assert.deepEqual(parseHash(h), { view: 'graph', id: null, tab: null, ticket: 'N1', ws: 'alpha' });
  assert.equal(makeHash({ view: 'graph', ticket: 'N1' }), '#/graph/~/N1');
  assert.equal(makeHash({ view: 'graph', id: 'O 1' }), '#/graph/O%201');
  assert.equal(makeHash({ view: 'ticket', ticket: 'A/B' }), '#/ticket/A%2FB');
});
