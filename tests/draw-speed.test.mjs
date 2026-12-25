// What makes a page slow to draw on a big board, pinned by the work it must not repeat (counts, never a clock).
import test from 'node:test';
import assert from 'node:assert/strict';
import { natural } from '../web/model/text.js';
import { num } from '../web/model/plan.js';
import { plain, outcomes, planOrder } from '../web/model/outcomes.js';
import { needsHtml, INBOX_ROWS } from '../web/views/question.js';
import { graphData } from '../web/model/graph-data.js';

const tk = (id, extra = {}) => ({ id, title: `Ticket ${id}`, body: '', stage: 'ready', parent: null, blockers: [], rank: 50, updated: 1e12, job: 'build', ...extra });

test('ids sort in natural order through one shared collator', () => {
  assert.deepEqual(['OF-10', 'OF-9', 'OF-100', 'OF-1'].sort(natural), ['OF-1', 'OF-9', 'OF-10', 'OF-100']);
  assert.equal(num, natural);
  const ks = [tk('OF-10'), tk('OF-9'), tk('OF-2', { blockers: ['OF-10'] })];
  assert.deepEqual(planOrder(ks).map(k => k.id), ['OF-9', 'OF-10', 'OF-2']);
});

test('a title is made plain once and the answer is the same each time', () => {
  assert.equal(plain('**Bold** [link](http://x.test/a).'), 'Bold link');
  assert.equal(plain('**Bold** [link](http://x.test/a).'), 'Bold link');
  assert.equal(plain(null), '');
  assert.equal(plain(undefined), '');
});

test('a frame that moves none of an outcome\'s inputs takes its card from the last frame', () => {
  const tickets = [tk('OF-1', { job: 'outcome' }), ...Array.from({ length: 30 }, (_, i) => tk(`OF-${i + 2}`, { parent: 'OF-1', stage: i % 2 ? 'done' : 'ready' }))];
  const outs = outcomes(tickets), place = {}, opts = { filter: 'all', now: 1e12, place };
  const a = graphData(outs, opts).nodes.find(n => n.kind === 'outcome'), b = graphData(outs, opts).nodes.find(n => n.kind === 'outcome');
  assert.equal(a.card, b.card, 'the same card object, not a new build');
  const c = graphData(outs, { ...opts, ctx: { asking: new Set(['OF-2']), reading: new Set() } }).nodes.find(n => n.kind === 'outcome');
  assert.notEqual(c.card, a.card, 'a new question changes the card, so it is built again');
});

test('the questions rail draws a bounded number of rows and always the open one', () => {
  const list = Array.from({ length: INBOX_ROWS * 3 }, (_, i) => ({ t: tk(`OF-${i + 1}`, { stage: 'waiting' }), q: { round: 1, at: 1, text: 'Which?', choices: [] }, o: null }));
  const rows = html => (html.match(/class="[^"]*\binbox-card\b|data-ask=|href="#\/needs\/OF-\d+"/g) ?? []).length;
  const opts = { sel: 'OF-1', detail: {}, answered: [], now: 1e12 };
  const small = needsHtml(list.slice(0, INBOX_ROWS), opts), big = needsHtml(list, opts);
  assert.ok(rows(big) <= rows(small) + 1, 'a long list draws no more rows than the limit');
  assert.match(big, /200 more, oldest first/);
  assert.doesNotMatch(small, /more, oldest first/, 'a short list is drawn whole');
  const far = needsHtml(list, { ...opts, sel: `OF-${INBOX_ROWS * 3}` });
  assert.match(far, new RegExp(`OF-${INBOX_ROWS * 3}\\b`), 'the open question is always a row');
});
