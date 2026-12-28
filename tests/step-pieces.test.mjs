process.env.TZ = 'America/New_York'; // the reader's own zone in these tests
// The pieces of the step panel (card/step-*.js): pure markup from the shapes of panelModel (model/step-panel.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headHtml, tabsHtml } from '../web/card/step-head.js';
import { answerHtml, metaHtml, checkButtonHtml } from '../web/card/step-facts.js';
import { timelineHtml } from '../web/card/step-timeline.js';
import { editsHtml } from '../web/card/step-edits.js';

const T = Date.UTC(2026, 11, 20, 14);
const text = h => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const tabs = [{ id: 'work', label: 'Work', sub: '2 of 3 done' }, { id: 'proof', label: 'Proof', sub: '4 left' }, { id: 'timeline', label: 'Timeline', sub: { text: 'Since', at: T } }];

test('the head draws the fingerprint and the title, with a ring only while a check waits or runs', () => {
  const still = headHtml({ mark: 'waiting', ring: null, title: 'A <step>' });
  assert.match(still, /oc-fp fp-wait/); assert.match(still, /A &lt;step&gt;/); assert.doesNotMatch(still, /lx-ring/);
  for (const ring of ['run', 'queue']) assert.match(headHtml({ mark: 'waiting', ring, title: 't' }), new RegExp(`oc-fp ${ring} fp-wait.*lx-ring`));
});

test('the tabs mark the selected one, and Edit sits on the Proof tab only when the proof can be edited', () => {
  const h = tabsHtml({ tabs, selected: 'proof', canEdit: true });
  assert.match(h, /data-tab="proof" aria-selected="true"/); assert.match(h, /data-tab="work" aria-selected="false"/);
  assert.match(h, /4 left<\/button><button[^>]*data-act="pedit:open"/);
  assert.match(h, /Since Dec 20</, 'an Eastern day, the same at any clock');
  assert.doesNotMatch(tabsHtml({ tabs, selected: 'work', canEdit: false }), /pedit:open/);
});

test('the answer and the dot line say each mode of the check, every time as a span', () => {
  assert.equal(text(answerHtml({ num: '4', unit: 'files left', tone: 'wait' })), '4 files left');
  const meta = { checkedAt: T, every: 'Every 60m', event: null };
  const wait = metaHtml(meta, { mode: 'wait', at: T + 36e5 });
  assert.match(wait, /data-mode="sago"/); assert.match(wait, /Every 60m/); assert.match(wait, /data-mode="soon"/);
  for (const [mode, words] of [['queued', 'Queued'], ['held', 'Held'], ['running', 'Checking now'], ['asked', 'Running your check']]) {
    const h = metaHtml(meta, { mode, since: T, why: mode === 'held' ? 'Waits: no free slot' : null });
    assert.match(h, new RegExp(`${words} <span class="tm" data-since="${T}" data-mode="sfor">`), mode);
    assert.equal(h.includes('no free slot'), mode === 'held');
  }
});

test('Check now runs a check, rests while one is on its way, and is not there when none can be asked', () => {
  assert.match(checkButtonHtml({ mode: 'wait' }, { check: true }), /data-act="pcheck:run"(?![^>]*disabled)/);
  for (const mode of ['queued', 'held', 'running', 'asked']) assert.match(checkButtonHtml({ mode }, { check: true }), /disabled/, mode);
  assert.equal(checkButtonHtml({ mode: 'none' }, { check: false }), '');
});

test('the timeline keeps its order, folds the done fixes and links every ticket', () => {
  const h = timelineHtml([
    { at: T + 2, type: 'now', title: '4 files left', links: [] },
    { at: T + 1, type: 'fix', title: 'Fixes', sub: '1 of 2 done', links: [{ id: 'G-2', title: 'Open one', state: 'r' }, { id: 'G-3', title: 'Done one', state: 'd' }] },
    { at: T, type: 'first', title: 'First check', sub: '16 files left', links: [] },
  ], { node: '<i class="mk"></i>', side: '<b class="side"></b>' });
  assert.ok(h.indexOf('4 files left') < h.indexOf('Fixes') && h.indexOf('Fixes') < h.indexOf('First check'));
  assert.ok(h.indexOf('class="mk"') < h.indexOf('class="side"'));
  assert.ok(h.indexOf('Open one') < h.indexOf('<details data-k="tl-done" data-keep-open>') && h.indexOf('<details') < h.indexOf('Done one'));
  assert.match(h, /href="[^"]*G-2[^"]*" data-oc-go data-tk-link="G-2"/);
  assert.match(h, /16 files left • Dec 20, 9:00 AM/);
});

test('the edits are one closed line, newest first, and only your own loosening is marked', () => {
  const edit = (at, by, to) => ({ at, by, changes: [{ field: 'target', from: { comparison: '<=', number: 1, unit: 'count' }, to }] });
  const loose = { comparison: '<=', number: 5, unit: 'count' };
  const h = editsHtml([edit(T - 3, 'proof-tune', loose), edit(T - 2, 'owner', loose), edit(T - 1, 'x-filing-session', loose), edit(T, 'owner', loose)]);
  assert.match(h, /<details class="lx-edits" data-k="edits" data-keep-open><summary><span>Edits 4<\/span><span class="lx-last">Last Dec 20, 9:00 AM/);
  assert.equal(h.match(/lx-loose/g).length, 2);
  assert.match(h, /1 earlier edit/); assert.match(h, /Filing session/);
  assert.equal(editsHtml([]), '');
});
