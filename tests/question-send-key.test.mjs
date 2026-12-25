// Command+Enter (Ctrl+Enter outside macOS) sends the answer in every question view: the question box on a card, the graph's
// pane and the question page, with the focus in the written field, on an option or on the view itself. When nothing can be sent
// yet it does nothing and shows no error. On the test DOM over a fake engine, through the real controllers.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { sizeGraph } from './helpers/boot.mjs';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';
import { S, onDraw, invalidate } from '../web/core/store.js';
import { draw } from '../web/draw.js';
import { dispatcher } from '../web/core/dispatch.js';
import { applyRoute } from '../web/ctl/nav.js';
import { load } from '../web/ctl/load.js';
import { askInPane } from '../web/ctl/graph.js';
import '../web/ctl/answer.js';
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
const doc = () => dom.document;
const $ = sel => doc().querySelector(sel);
const VIEWS = {
  'the question box': { hash: '#/graph/~/P', root: '.qnode', fid: 'g-ans' },
  'the graph pane': { hash: '#/graph', root: '.gside', fid: 'p-ans', open: () => askInPane('P', 'P-1') },
  'the question page': { hash: '#/needs/P-1', root: 'form[data-act="answer"]', fid: 'p-ans' },
};
async function view(v) {
  const env = makeEnv(engineRoutes({ tickets, details, questions, extra: { 'POST tickets/P-1/answer': {} } }));
  onDraw(draw);
  env.loc.hash = v.hash; applyRoute(); await load();
  v.open?.(); invalidate(); env.frame();
  doc().activeElement?.blur?.();
  return env;
}
const option = (v, label) => [...doc().querySelectorAll(`${v.root} button.op`)].find(b => b.textContent.includes(label));
const click = (env, el) => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); env.frame(); };
const send = (el, mod = 'metaKey') => el.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', [mod]: true, bubbles: true, cancelable: true }));
const answers = env => env.sent('POST', /tickets\/P-1\/answer$/);
const settle = env => new Promise(r => realST(r, 10)).then(() => env.frame());

for (const [where, v] of Object.entries(VIEWS)) {
  test(`${where}: Command+Enter on a picked option sends the answer once`, async () => {
    const env = await view(v);
    assert.ok(option(v, 'Yes'), `${where} drew its options`);
    click(env, option(v, 'Yes'));
    send(option(v, 'Yes')); await settle(env);
    assert.equal(answers(env).length, 1);
    assert.equal(answers(env)[0].body.choice, 'Yes');
  });

  test(`${where}: Command+Enter in the written Something else field sends the words once`, async () => {
    const env = await view(v);
    click(env, option(v, 'Something else'));
    const f = doc().getElementById(v.fid);
    f.value = 'do it my way'; f.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    send(doc().getElementById(v.fid)); await settle(env);
    assert.equal(answers(env).length, 1);
    assert.match(answers(env)[0].body.text, /do it my way/);
  });

  test(`${where}: Ctrl+Enter with the focus on the view itself sends the picked answer once`, async () => {
    const env = await view(v);
    click(env, option(v, 'No'));
    doc().activeElement?.blur?.();
    send(doc().body, 'ctrlKey'); await settle(env);
    assert.equal(answers(env).length, 1);
    assert.equal(answers(env)[0].body.choice, 'No');
  });

  test(`${where}: the Send button carries the Command+Enter hint`, async () => {
    await view(v);
    assert.ok($(`${v.root} button[type="submit"].qadd`), 'the send button draws the hint class');
  });

  test(`${where}: Command+Enter with nothing to send does nothing and shows no error`, async () => {
    const env = await view(v);
    send(doc().body); send(option(v, 'Yes')); await settle(env);
    assert.equal(answers(env).length, 0);
    assert.equal($(`${v.root} .msg-err`), null, 'no error line');
    assert.notEqual(S.sent?.err, true);
  });
}

test('the send button of every question view shows the Command+Enter hint', () => {
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.match(css, /\.qadd::after \{ content:'⌘ ↵'/);
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /graph\.css/, 'the page loads the sheet that draws the hint');
});
