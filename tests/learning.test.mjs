import { test } from 'node:test';
import assert from 'node:assert/strict';
import { learningHtml } from '../web/views/learning.js';
import { lessonRow, lessonTree, lessonIn } from '../web/model/lessons.js';

const D = 864e5, now = 100 * D;
const rows = [
  { id: 'a', text: 'Ask before money', level: 'you', scope: 'all', status: 'proposed', sources: ['file:you/limits.md'], at: now - D },
  { id: 'b', text: 'Show looks first', scope: 'board', status: 'kept', sources: ['file:reviews/taste.md'], at: now - 3 * D, history: [{ at: now - 9 * D, status: 'proposed' }, { at: now - 3 * D, status: 'kept' }] },
  { id: 'c', text: 'Read the test first', scope: 'board', status: 'proposed', sources: ['file:runbooks/sections/testing.md'], at: now - 2 * D },
  { id: 'd', text: 'Restart after a change', scope: 'repo', status: 'proposed', sources: ['r1'], at: now - 40 * D },
];

test('a lesson takes its level from the engine, else from its file, else it is a runbook lesson', () => {
  assert.deepEqual(rows.map(r => lessonRow(r).level), ['you', 'review', 'runbook', 'runbook']);
  assert.deepEqual(rows.map(r => lessonRow(r).file), ['you/limits.md', 'reviews/taste.md', 'runbooks/sections/testing.md', null]);
});

test('the tree shows the three levels with their files at their depth, and lessons from runs apart', () => {
  const t = lessonTree(rows.map(lessonRow));
  assert.deepEqual(t.map(n => [n.key, n.depth]), [
    ['level:you', 0], ['dir:you', 1], ['file:you/limits.md', 2],
    ['level:review', 0], ['dir:reviews', 1], ['file:reviews/taste.md', 2],
    ['level:runbook', 0], ['dir:runbooks', 1], ['dir:runbooks/sections', 2], ['file:runbooks/sections/testing.md', 3], ['runs', 1],
  ]);
  assert.ok(lessonIn(lessonRow(rows[2]), 'dir:runbooks') && lessonIn(lessonRow(rows[2]), 'level:runbook') && !lessonIn(lessonRow(rows[2]), 'level:you'));
  assert.ok(lessonIn(lessonRow(rows[3]), 'runs'));
});

test('the page: tree, history, grouped lessons and the review sheet; no description text', () => {
  const h = learningHtml(rows, { now, tab: 'proposed' });
  assert.match(h, /data-act="lscope:file:runbooks\/sections\/testing\.md"/, 'a file opens its lessons');
  assert.match(h, /class="lhist"/, 'the history of learning is drawn');
  assert.equal((h.match(/class="lbar/g) ?? []).length, 30, 'one bar per day for 30 days');
  assert.match(h, /data-act="lesson:kept:/);
  assert.doesNotMatch(h, /<p[ >]/, 'no paragraphs of description');
  const only = learningHtml(rows, { now, tab: 'proposed', scope: 'level:you' });
  assert.match(only, /Ask before money/);
  assert.doesNotMatch(only, /Read the test first/);
  const kept = learningHtml(rows, { now, tab: 'kept', sel: 'b' });
  assert.match(kept, /class="lev[^"]*"[^]*Kept/, 'a lesson shows its own history');
  assert.match(learningHtml(rows.map(r => ({ ...r, sample: true })), { now }), />Sample</, 'sample rows carry one Sample tag');
});

test('a you or review file path wins over the engine level, which marks every file import a runbook lesson', () => {
  const imp = (file) => lessonRow({ id: file, text: 't', level: 'runbook', scope: 'all', status: 'proposed', sources: ['file:' + file], at: 0 }).level;
  assert.deepEqual([imp('you/replies.md'), imp('reviews/taste.md'), imp('runbooks/build.md')], ['you', 'review', 'runbook']);
});

test('with no lesson learned in 30 days the empty history strip is left out', () => {
  assert.doesNotMatch(learningHtml([], { now }), /class="lhist"/);
  assert.doesNotMatch(learningHtml([rows[3]], { now }), /class="lhist"/, 'a lesson from 40 days ago draws no strip');
  assert.match(learningHtml([rows[0]], { now }), /class="lhist"/);
});

test('while a keep, retire or change is sent the sheet says Saving and its buttons are off', () => {
  const h = learningHtml(rows, { now, sel: 'a', busy: 'a' });
  assert.match(h, /<button type="button" class="btn" disabled aria-busy="true">Saving…<\/button>/);
  assert.doesNotMatch(h, /data-act="lesson:kept:a"/, 'no second keep while the first is sent');
  assert.match(learningHtml(rows, { now, sel: 'a' }), /data-act="lesson:kept:a"/);
});

test('a failed lessons read says so with Try again; a true empty list keeps its own empty screen', () => {
  const failed = learningHtml(null, { now });
  assert.match(failed, /class="center calm"[^>]*role="status"/, 'a centred notice');
  assert.match(failed, /The lessons did not load/);
  assert.match(failed, /<button type="button" class="btn acc" data-act="lretry">Try again<\/button>/);
  assert.doesNotMatch(failed, /No lessons/);
  const empty = learningHtml([], { now });
  assert.doesNotMatch(empty, /did not load|lretry/);
  assert.match(empty, /Nothing to review/);
});

test('the history has a visible caption and a legend naming each colour; none when nothing was learned', () => {
  const h = learningHtml(rows, { now, tab: 'proposed' });
  assert.match(h, /<h2 class="lcap">Lessons learned, last 30 days<\/h2>/);
  assert.match(h, /class="llegend"><span class="proposed">To review<\/span><span class="kept">In use<\/span><span class="retired">Retired<\/span>/);
  assert.doesNotMatch(learningHtml([], { now, tab: 'proposed' }), /lcap|llegend/);
});
