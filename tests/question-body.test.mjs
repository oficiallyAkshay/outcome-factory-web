// A question's body (the engine's detail: what is asked, why, what each answer changes) shows under its title and above the
// choices, in the pane and on the full page. A long body wraps and is never cut. An older question with no body shows its first
// evidence item in that place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { askNodeHtml, needsHtml } from '../web/views/question.js';

const LONG = `Switch the work streams to repository lists. ${'Each stream keeps its outcomes, mode and slots. '.repeat(12)}The end.`;
const Q = body => ({ kind: 'question', round: 2, body: { text: 'Switch the work streams?', choices: ['Yes', 'No'], suggestion: 'Yes', ...body } });
const t = { id: 'X-1', title: 'a ticket' };
const pane = q => askNodeHtml({ t, q }, {});
const page = q => needsHtml([{ t, q, at: 1, outcome: null }], { sel: 'X-1', detail: { 'X-1': { entries: [q] } } });
const order = (html, body) => {
  const h1 = html.indexOf('Switch the work streams?</h1>'), b = html.indexOf(body), c = html.indexOf('class="op');
  assert.ok(h1 >= 0 && b > h1 && c > b, `title ${h1} < body ${b} < choices ${c}`);
};

for (const [name, draw] of [['pane', pane], ['full page', page]]) {
  test(`${name}: a question's body shows whole between the title and the choices`, () => {
    const html = draw(Q({ body: LONG }));
    assert.match(html, /<p class="qtext">Switch the work streams to repository lists\./);
    order(html, LONG.slice(0, 40));
    assert.ok(html.includes('The end.</p>'), 'the long body is never cut');
  });

  test(`${name}: an older question with no body shows its first evidence item there`, () => {
    order(draw(Q({ evidence: ['The live board still lists teams.', 'Second item.'] })), '<p class="qtext">The live board still lists teams.</p>');
    assert.doesNotMatch(draw(Q({ evidence: ['The live board still lists teams.', 'Second item.'] })), /Second item/);
    order(draw(Q({ evidence: 'One evidence string.' })), '<p class="qtext">One evidence string.</p>');
  });

  test(`${name}: a pick question with evidence and no body shows no finding's report above its choices`, () => {
    const report = 'Current: the box fills. Result: x. Evidence: y. Expected: z. Felt: a. Benefit: b. Method: c. Fix: d.';
    const html = draw(Q({ picks: true, choices: ['First finding', 'Second finding'], evidence: [report, 'Second report.'] }));
    assert.doesNotMatch(html, /class="qtext"/);
    assert.ok(!html.includes('Current: the box fills'), 'no finding report sits above the list');
    const h1 = html.indexOf('Switch the work streams?</h1>'), c = html.indexOf('class="op');
    assert.ok(h1 >= 0 && c > h1, 'the first choice card follows the title');
    assert.doesNotMatch(html.slice(h1, c), /<p class="qtext">/);
  });

  test(`${name}: no body and no evidence draws no empty block`, () => {
    assert.doesNotMatch(draw(Q({})), /class="qtext"/);
  });
}
