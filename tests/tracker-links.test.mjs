// Tracker text on screen: a Markdown link reads as its short words, never as raw marks, and nothing it holds becomes markup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unlink } from '../web/model/text.js';
import { prose } from '../web/ui/html.js';
import { outcomes, doneWhen, plain } from '../web/model/outcomes.js';
import { activity } from '../web/model/activity.js';
import { readQuestion } from '../web/model/questions.js';
import { overviewHtml, goalText } from '../web/views/outcome.js';
import { sheetHtml } from '../web/views/sheet.js';
import { choicesHtml, questionHeadHtml } from '../web/views/question.js';
import { T } from './fe-env.mjs';

const U = id => `https://example.com/issue/${id}`;
const LIST = `Tickets: [AST-1](<${U('AST-1')}>), [AST-2](<${U('AST-2')}>).`;
const RAW = /\]\(|<https?:|&lt;https?:/;

test('links with angle brackets, plain links and bare autolinks read as short words', () => {
  assert.equal(unlink(LIST), 'Tickets: AST-1, AST-2.');
  assert.equal(unlink(`see <${U('ENS-41')}/some-slug> and <https://github.com/a/b/pull/12>`), 'see ENS-41 and #12');
  assert.equal(unlink('<https://example.com/docs/api.md> or <https://example.com>'), 'example.com/…/api.md or example.com');
  assert.equal(unlink(`[${U('AST-3')}](<${U('AST-3')}>) [wiki](https://en.wikipedia.org/wiki/A_(b))`), 'AST-3 wiki');
  assert.equal(plain(`<${U('AST-4')}>`), 'AST-4');
  assert.equal(unlink('a <b> c, [x] (y), <javascript:alert(1)>'), 'a <b> c, [x] (y), <javascript:alert(1)>', 'what is no web link stays text');
});

test('nothing from a link becomes markup', () => {
  assert.equal(prose('[<img src=x onerror=1>](<https://e.com>)'), '&lt;img src=x onerror=1&gt;');
  assert.doesNotMatch(prose('[a](<javascript:alert(1)>) <data:text/html,x>'), /<|javascript:/);
});

test("a Done when line's detail and value, from the body or from the engine's line record, show no raw link", () => {
  const body = `Done when\n\n* Pages reviewed\n  ${LIST}\n`;
  assert.doesNotMatch(doneWhen(body)[0].detail, RAW);
  const head = T('P', null, 'running', { body, lines: [{ state: 'not met', value: `0 of 2: <${U('AST-1')}>`, detail: LIST }] });
  const [o] = outcomes([head, T('P-1', 'P', 'ready')]);
  assert.deepEqual([o.lines[0].detail, o.lines[0].now], ['Tickets: AST-1, AST-2', '0 of 2: AST-1']);
  const html = overviewHtml(o, { now: 1 });
  assert.match(html, /Tickets: AST-1, AST-2/);
  assert.doesNotMatch(html, RAW);
});

test('the goal, the activity feed, the ticket view and a question show tracker links as short words', () => {
  assert.equal(goalText(`## Goal\nShip <${U('AST-5')}>`), 'Ship AST-5');
  const entry = { kind: 'finding', at: 1, body: { text: LIST } };
  assert.doesNotMatch(activity({ P: { entries: [entry] } }, [], { now: 1 })[0].items[0].text, RAW);
  const q = { kind: 'question', round: 1, at: 2, body: { text: `Which of [AST-1](<${U('AST-1')}>)?\n${LIST}`, choices: [{ label: `Keep <${U('AST-2')}>`, description: LIST, pros: [LIST], cons: [LIST] }] } };
  const answer = { kind: 'answer', round: 1, at: 3, body: { choice: null, text: LIST } };
  const sheet = sheetHtml({ id: 'P-1', stage: 'ready', body: LIST, entries: [entry, q, answer] }, { now: 4, ctx: { byId: {} } });
  assert.doesNotMatch(sheet, RAW);
  assert.doesNotMatch(readQuestion(q.body.text).head, RAW);
  assert.doesNotMatch(questionHeadHtml({ t: { id: 'P-1' }, q }) + choicesHtml(q, 'P-1', { page: true }), RAW);
});

test('an open question with a link is not listed again under "since you looked"', () => {
  const text = `Keep [AST-1](<${U('AST-1')}>)?`;
  const [o] = outcomes([T('P', null, 'running', { job: 'outcome' }), T('P-1', 'P', 'waiting')]);
  const detail = { 'P-1': { entries: [{ kind: 'question', round: 1, at: 5, body: { text } }] } };
  assert.doesNotMatch(overviewHtml({ ...o, asks: o.kids }, { now: 9, seen: 1, detail }), /class="it2"><span class="k">Asked/);
});

test('a Done-when line key is not shown, escaped or not, and Markdown escapes read as the mark', () => {
  assert.equal(unlink('You approve one plan \\[you-approve-one\\]'), 'You approve one plan');
  assert.equal(unlink('Work stops at your signs [work-stops-at]'), 'Work stops at your signs');
  assert.equal(unlink('- [ ] One line \\[one-line\\] \\[one-line\\]\n- [x] Two [two-2]'), '- [ ] One line\n- [x] Two');
  assert.equal(unlink('Costs \\*5\\* and \\_x\\_ (see [docs](https://a.b/c))'), 'Costs *5* and _x_ (see docs)');
  assert.equal(unlink('A [draft] in the middle stays'), 'A [draft] in the middle stays');
});
