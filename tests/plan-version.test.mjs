// A revised plan on an approval question: the plan shows its version, date and what changed, its build notes sit under it as
// notes, and an earlier version stays reachable, marked replaced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planGroups } from '../web/model/questions.js';
import { askNodeHtml, needsHtml } from '../web/views/question.js';
import { sheetHtml } from '../web/views/sheet.js';

const H1 = '1'.repeat(64), H2 = '2'.repeat(64), HN = 'a'.repeat(64);
const V1 = { hash: H1, name: 'install-plan.md', type: 'text/markdown', title: 'How the install works', version: 1, date: '2026-12-09', change: 'First version' };
const V2 = { ...V1, hash: H2, version: 2, date: '2026-12-10', change: 'Split the install into two steps' };
const NOTES = { hash: HN, name: 'install-plan.build-notes.md', type: 'text/markdown', title: 'Build notes', notes: true, plan: 'install-plan.md', version: 2, date: '2026-12-10' };
const first = { kind: 'question', round: 1, at: 1, body: { text: 'Approve the plan? (install-plan.md v1)', choices: ['Approve (install-plan.md v1)', 'Revise'], attachments: [V1] } };
const answer = { kind: 'answer', round: 1, at: 2, body: { text: 'Revise: two steps' } };
const second = { kind: 'question', round: 2, at: 3, body: { text: 'Approve the plan? (install-plan.md v2)', choices: ['Approve (install-plan.md v2)', 'Revise'], attachments: [V2, NOTES] } };
const entries = [first, answer, second];
const ask = { t: { id: 'X-1', title: 'plan' }, q: second, at: 3 };
const blocks = html => html.split(/class="qdoc(?=[ "])/).slice(1);

test('the plan carries its version and date, its notes sit under it, and the earlier version is listed as replaced', () => {
  const [g, ...rest] = planGroups(second, '', [first.body, second.body]);
  assert.equal(rest.length, 0, 'the notes are no second plan');
  assert.deepEqual({ v: g.version, latest: g.latest, replaced: g.replaced, date: g.date, change: g.change }, { v: 2, latest: true, replaced: false, date: '2026-12-10', change: 'Split the install into two steps' });
  assert.deepEqual(g.notes.map(n => n.hash), [HN]);
  assert.deepEqual(g.earlier.map(e => [e.version, e.replaced]), [[1, true]]);
  const [old] = planGroups(first, '', [first.body, second.body]);
  assert.deepEqual({ latest: old.latest, replaced: old.replaced, by: old.by }, { latest: false, replaced: true, by: 2 }, 'a later question revised it');
  assert.equal(planGroups({ body: { attachments: [{ ...V1, replaced: true }] } })[0].replaced, true, 'the engine’s mark is read');
});

test('on the approval question one plan card shows v2 as Latest, its notes inside it, and v1 inside it as Replaced', () => {
  const views = {
    'the Needs page': needsHtml([ask], { sel: 'X-1', detail: { 'X-1': { entries } }, now: 3 }),
    'the question box': askNodeHtml(ask, { entries }),
  };
  for (const [where, html] of Object.entries(views)) {
    assert.equal((html.match(/class="qdoc[ "]/g) ?? []).length, 1, `${where}: one plan card`);
    assert.match(html, /<span class="qver now">v2 · Latest<\/span>/, where);
    assert.match(html, /Dec 10, 2026 · Split the install into two steps/, where);
    assert.match(html, /class="qsub note"[^]*Build notes for v2/, where);
    assert.match(html, /class="qsub old"[^]*<span class="qver old">v1 · Replaced<\/span>/, where);
    assert.ok(html.includes(`data-act="doc:${H1}:install-plan.md"`), `${where}: v1 can be read`);
  }
});

test('in the ticket view the round that asked v1 is marked Replaced and the v2 round Latest', () => {
  const html = sheetHtml({ id: 'X-1', stage: 'waiting', entries }, { now: 3, ctx: { byId: {} } });
  const [r1, r2] = blocks(html);
  assert.match(r1, /^ replaced"/);
  assert.match(r1, /v1 · Replaced by v2/);
  assert.match(r2, /v2 · Latest/);
  assert.doesNotMatch(html, /class="qsub old"/, 'each round already shows its own version');
});

test('a document with no version shows as before', () => {
  const html = askNodeHtml({ t: { id: 'X-2' }, q: { round: 1, body: { text: 'Read it', attachments: [{ hash: H1, name: 'report.md', type: 'text/markdown', title: 'Report' }] } } }, {});
  assert.doesNotMatch(html, /qver|qsub/);
  assert.match(html, /<b>Report<\/b><small>report.md<\/small>/);
});
