// A pick of Something else puts the cursor at the end of its written field, in the question box beside a card and on the question
// page, by click and by number key; any other pick leaves the focus where it is. On the test DOM over a fake engine.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { sizeGraph } from './helpers/boot.mjs';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';
import { S, onDraw } from '../web/core/store.js';
import { draw } from '../web/draw.js';
import { dispatcher } from '../web/core/dispatch.js';
import { applyRoute } from '../web/ctl/nav.js';
import { load } from '../web/ctl/load.js';
import '../web/ctl/answer.js';
import '../web/ctl/graph.js';
import '../web/ctl/keys.js';

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
dispatcher.install(dom.document);
sizeGraph(dom);
const realST = globalThis.setTimeout;
afterEach(() => new Promise(r => realST(r, 30)));

const tickets = [T('P', null, 'running', { job: 'outcome', body: 'Done when\n- [ ] it works\n' }), T('P-1', 'P', 'waiting')];
const details = { 'P-1': { id: 'P-1', entries: [Qe(1, { text: 'Pick one?' })] } };
const questions = [{ ticket: 'P-1', round: 1, at: 1, text: 'Pick one?', choices: [{ label: 'Yes' }, { label: 'No' }] }];
async function page(hash) {
  const env = makeEnv(engineRoutes({ tickets, details, questions }));
  onDraw(draw);
  env.loc.hash = hash; applyRoute(); await load();
  doc().activeElement?.blur?.();
  env.frame();
  return env;
}
const doc = () => dom.document;
const row = (root, label) => [...doc().querySelectorAll(`${root} button.op`)].find(b => b.textContent.includes(label));
const click = el => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
const key = k => doc().body.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

for (const [where, hash, root, fid] of [['the question page', '#/needs/P-1', 'form[data-act="answer"]', 'p-ans'], ['the question box', '#/graph/~/P', '.qnode', 'g-ans']]) {
  test(`${where}: a click on Something else puts the cursor in its written field; a click on another option does not`, async () => {
    const env = await page(hash);
    assert.ok(row(root, 'Yes'), `${where} drew its options`);
    click(row(root, 'Yes')); env.frame();
    assert.notEqual(doc().activeElement?.id, fid, 'another option leaves the field alone');
    click(row(root, 'Something else')); env.frame();
    assert.equal(doc().activeElement?.id, fid, 'the written field has the focus');
    assert.equal(doc().getElementById(fid).hidden, false, 'and shows');
  });
}

test('the question page: text already written stays, with the cursor at its end', async () => {
  const env = await page('#/needs/P-1');
  const f = doc().getElementById('p-ans');
  f.value = 'my words'; f.dispatchEvent(new dom.window.Event('input', { bubbles: true })); // typed before the pick
  click(row('form[data-act="answer"]', 'Something else')); env.frame();
  const g = doc().getElementById('p-ans');
  assert.equal(doc().activeElement, g);
  assert.equal(g.value, 'my words');
  assert.deepEqual([g.selectionStart, g.selectionEnd], [8, 8]);
});

test('the question page: the number key of Something else puts the cursor in its field; the key of another option does not', async () => {
  const env = await page('#/needs/P-1');
  const n = [...doc().querySelectorAll('form[data-act="answer"] button.op')].findIndex(b => b.textContent.includes('Something else')) + 1;
  key('1'); env.frame();
  assert.notEqual(doc().activeElement?.id, 'p-ans');
  key(String(n)); env.frame();
  assert.equal(S.pick['P-1'], 'other');
  assert.equal(doc().activeElement?.id, 'p-ans');
});
