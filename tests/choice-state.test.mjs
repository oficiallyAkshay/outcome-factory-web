// The drawn selection of every option control is the state, and a pick belongs to one question (a ticket's round). The fault
// A pick-one that followed a pick of several showed three radios on, because the picks were kept by ticket alone.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { sizeGraph } from './helpers/boot.mjs';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';
import { S, onDraw, invalidate } from '../web/core/store.js';
import { draw } from '../web/draw.js';
import { dispatcher } from '../web/core/dispatch.js';
import { applyRoute } from '../web/ctl/nav.js';
import { load } from '../web/ctl/load.js';
import { submitAnswer } from '../web/ctl/answer.js';
import { stopChasing } from '../web/ctl/fresh.js';
import { answerFor, answerOptions, answeredLabels } from '../web/model/questions.js';
import { choiceCardsHtml, choicesHtml } from '../web/views/question.js';

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
dispatcher.install(dom.document);
sizeGraph(dom);

const realST = globalThis.setTimeout;
afterEach(() => { stopChasing?.(); return new Promise(r => realST(r, 30)); });

const SEVERAL = Qe(2, { multi: true, choices: ['one', 'two', 'three', 'four'].map(label => ({ label })) });
const ONE = Qe(3, { choices: [{ label: 'Approve' }, { label: 'Remove the lines' }, { label: 'Refuse' }], suggestion: 'Remove the lines' });

async function page(hash, { gtab = null, askOnly = null } = {}) {
  const entries = [SEVERAL];
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running', { job: 'outcome' }), T('P-1', 'P', 'waiting')], extra: {
    'GET tickets/P-1': () => ({ id: 'P-1', entries: [...entries] }),
    'GET questions?state=open&limit=1000': () => { const q = entries.filter(e => e.kind === 'question').at(-1); return [{ ticket: 'P-1', round: q.round, at: q.at, ...q.body }]; },
    'POST tickets/P-1/answer': () => ({ ok: true }),
  } }));
  onDraw(draw);
  env.loc.hash = hash; applyRoute(); S.gtab = gtab ?? S.gtab; S.askOnly = askOnly;
  const redraw = () => { invalidate(); env.flush(); env.frame(); };
  await load(); redraw();
  // The next round of the same ticket: a follow-up question replaces the pick of several.
  const nextRound = async () => { entries.push({ kind: 'answer', round: 2, body: { choice: null, text: 'one' } }, ONE); S.detail = {}; S.detailAt = {}; await load(); redraw(); };
  return { env, redraw, nextRound };
}
const q = sel => [...dom.document.querySelectorAll(sel)];
const words = el => el.querySelector('b').textContent;
const radios = root => q(`${root} [role="radio"]`);
const on = list => list.filter(b => b.getAttribute('aria-checked') === 'true').map(words);
const marked = list => list.filter(b => b.classList.contains('pick')).map(words);

const SURFACES = [
  ['the Needs you page', '#/needs/P-1', {}, '.dec', 'page'],
  ["an outcome's Needs you tab", '#/outcomes/P/needs', {}, '.dec', 'page'],
  ["the graph's outcome pane", '#/graph/~/P', { gtab: 'needs' }, '.gside', 'page'],
  ['the question box on the graph', '#/graph/~/P', { askOnly: 'P' }, '.qnode', 'box'],
];

for (const [name, hash, opts, root, where] of SURFACES) {
  test(`${name}: a pick-one after a pick of several starts untouched, shows one radio on after every click, and sends that one`, async () => {
    const { env, redraw, nextRound } = await page(hash, opts);
    const boxes = () => q(`${root} [role="checkbox"]`);
    assert.equal(boxes().length, 4, 'the pick of several is drawn');
    for (const i of [0, 1, 2]) { boxes()[i].click(); redraw(); }
    assert.equal(on(boxes()).length, 3);
    await nextRound();
    assert.deepEqual(on(radios(root)), ['Remove the lines'], 'the new question holds its own suggestion, not the last round\'s picks');
    assert.deepEqual(marked(radios(root)), ['Remove the lines']);
    for (const label of ['Approve', 'Refuse', 'Remove the lines', 'Refuse']) {
      radios(root).find(b => words(b) === label).click(); redraw();
      assert.deepEqual(on(radios(root)), [label]);
      assert.deepEqual(marked(radios(root)), [label]);
    }
    await submitAnswer('P-1', '', { where });
    assert.deepEqual(env.sent('POST', /answer/).map(c => c.body), [{ round: 3, choice: 'Refuse', text: '' }]);
  });
}

test('an untouched pick-one after a pick of several sends the option it shows', async () => {
  const { env, redraw, nextRound } = await page('#/needs/P-1');
  q('.dec [role="checkbox"]')[0].click(); redraw();
  await nextRound();
  await submitAnswer('P-1', '', { where: 'page' });
  assert.equal(env.sent('POST', /answer/)[0].body.choice, 'Remove the lines');
});

test('a screen question draws the engine\'s three answers, marks Take them out, and sends it', () => {
  const NEW = Qe(4, { screen: 'k', choices: [{ label: 'Send them' }, { label: 'Take them out' }, { label: 'Stop' }], suggestion: 'Take them out' });
  assert.deepEqual(answerOptions(NEW).filter(o => !o.own).map(o => o.label), ['Send them', 'Take them out', 'Stop'], 'no answer the engine did not send');
  const html = choicesHtml(NEW, 'P-1', { page: true });
  assert.equal(html.match(/aria-checked="true"/g).length, 1);
  assert.equal(answerFor(NEW, undefined, '').body.choice, 'Take them out');
});

test('a pick-one draws one mark and sends it, whatever the pick holds', () => {
  const html = choicesHtml(ONE, 'P-1', { pick: ['A', 'B', 'C'], page: true });
  assert.equal(html.match(/aria-checked="true"/g).length, 1);
  assert.equal(answerFor(ONE, ['A', 'B', 'C'], '').body.choice, 'Approve');
});

test('an answered round marks exactly what was answered: the choice, or whole listed labels, never part of a sentence', () => {
  const labels = ['Approve', 'Approve all', 'Reading, not Running', 'Refuse'];
  assert.deepEqual(answeredLabels(labels, { choice: 'Approve', text: 'but do not Refuse' }), ['Approve']);
  assert.deepEqual(answeredLabels(labels, { choice: null, text: 'Approve all, Reading, not Running\nand Refuse the rest' }).sort(), ['Approve all', 'Reading, not Running']);
  assert.deepEqual(answeredLabels(labels, { choice: null, text: 'I will not Approve this' }), []);
  const cards = choiceCardsHtml(labels, { choice: 'Refuse', text: '' });
  assert.equal(cards.match(/op many pick/g).length, 1);
});

test('picks are read and written only through pickOf and setPick, which tie them to the question', () => {
  const web = new URL('../web/', import.meta.url);
  const files = readdirSync(web, { recursive: true }).filter(f => f.endsWith('.js') && !f.startsWith('vendor') && f !== 'core/model.js');
  assert.deepEqual(files.filter(f => /\bS\.pick(\[|\.)/.test(readFileSync(new URL(f, web), 'utf8').replace(/^\s*\/\/.*$/gm, ''))), []);
});
