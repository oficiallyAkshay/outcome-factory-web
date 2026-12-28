// A question with a page shows Open page by its title in the pane, the graph's box and the history; one without looks as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageOf, rounds } from '../web/model/questions.js';
import { questionHeadHtml, pageBtnHtml, needsHtml, askNodeHtml } from '../web/views/question.js';
import { qaHtml } from '../web/views/sheet.js';
import { S } from '../web/core/store.js';
import { pressPage, notePressRoute } from '../web/ctl/pagepress.js';
import { canPress, pressKey, PRESS_ROUTE } from '../web/model/pagepress.js';
import { makeEnv, later } from './fe-env.mjs';

const t = { id: 'X-1', title: 'Pick' };
const withPage = page => ({ round: 1, body: { text: 'Which look?', page } });
const API = 'http://127.0.0.1:7878';

test('a page address is a web address, or a path on the engine; never a script', () => {
  assert.equal(pageOf(withPage('https://e.example/p/abc'), API).href, 'https://e.example/p/abc');
  assert.equal(pageOf(withPage({ url: '/p/tok', title: 'Report' }), API).href, `${API}/p/tok`);
  assert.equal(pageOf(withPage({ url: '/p/tok', title: 'Report' }), API).title, 'Report');
  for (const bad of ['javascript:alert(1)', '//evil.example/x', 'data:text/html,x', '', null, {}]) assert.equal(pageOf(withPage(bad), API), null);
  assert.equal(pageOf(withPage('/p/tok'), ''), null, 'a path with no engine address is no page');
});

test('the head shows Open page as a new-tab link, and only when the question has a page', () => {
  const on = questionHeadHtml({ t, q: withPage('https://e.example/p/abc') }, { api: API });
  assert.match(on, /<a class="btn sm" data-open-page href="https:\/\/e\.example\/p\/abc" target="_blank" rel="noopener"[^>]*>Open page/);
  const off = questionHeadHtml({ t, q: { round: 1, body: { text: 'Which look?' } } }, { api: API });
  assert.doesNotMatch(off, /data-open-page|Open page/);
  const old = questionHeadHtml({ t, q: { round: 1, body: { text: 'Which look?', page: 'not a page' } } });
  assert.equal(old, off, 'an older engine that sends no usable page shows the question as before');
  assert.equal(pageBtnHtml(null), '');
});

test('the history keeps the page of a round', () => {
  const [r] = rounds([{ kind: 'question', round: 1, body: { text: 'x', page: '/p/t' } }]);
  assert.equal(r.page, '/p/t');
  assert.equal('page' in rounds([{ kind: 'question', round: 1, body: { text: 'x' } }])[0], false);
});

// ---- the press: Open page asks the engine first ----
const HREF = 'https://e.example/p/abc';
const press = { 'GET version': { version: '1.0.0', api: '0.14.0' } };
const pageQ = withPage(HREF);
const draw = (preview = S.preview) => pageBtnHtml(pageQ, API, { id: 'X-1', preview });
const setup = routes => { const env = makeEnv({ ...press, ...routes }); S.engine = { version: '1.0.0', api: '0.14.0' }; notePressRoute(); return env; };

test('ok opens the address once and reports that it loaded', async () => {
  const env = setup({ 'POST tickets/X-1/page/press': { ok: true, press: 'p1' }, 'POST tickets/X-1/page/press/end': { ok: true } });
  const opened = [];
  await pressPage('X-1', HREF, { open: h => opened.push(h) });
  assert.deepEqual(opened, [HREF]);
  assert.deepEqual(env.calls.filter(c => c.path.endsWith('/end')).map(c => c.body), [{ press: 'p1', loaded: true }]);
  assert.equal(S.preview[pressKey('X-1', HREF)], undefined);
});

test('a reason opens nothing, shows its sentence and Open again', async () => {
  setup({ 'POST tickets/X-1/page/press': { ok: false, reason: 'The page is not running.' } });
  const opened = [];
  await pressPage('X-1', HREF, { open: h => opened.push(h) });
  assert.deepEqual(opened, []);
  const h = draw();
  assert.match(h, /The page is not running\./);
  assert.match(h, /data-open-page[^>]*data-act="pageopen"[^>]*>Open again/);
});

test('a second press while opening does nothing', async () => {
  const gate = later(), env = setup({ 'POST tickets/X-1/page/press': () => gate.p, 'POST tickets/X-1/page/press/end': { ok: true } });
  const opened = [], first = pressPage('X-1', HREF, { open: h => opened.push(h) });
  assert.match(draw(), /disabled aria-busy="true"[^>]*>Opening…/);
  await pressPage('X-1', HREF, { open: h => opened.push(h) });
  assert.equal(env.calls.filter(c => c.path.endsWith('/page/press')).length, 1);
  gate.resolve({ ok: true }); await first;
  assert.deepEqual(opened, [HREF]);
});

test('no answer in 10 seconds is a reason', async () => {
  setup({ 'POST tickets/X-1/page/press': () => new Promise(() => {}) });
  const opened = [];
  await pressPage('X-1', HREF, { open: h => opened.push(h), timeout: 5 });
  assert.deepEqual(opened, []);
  assert.match(draw(), /did not answer in 10 seconds[^]*|Open again/);
  assert.match(draw(), /Open again/);
});

test('an old engine draws the plain link', () => {
  makeEnv({}); S.engine = { version: '0.9.0', api: '0.13.0' }; notePressRoute();
  assert.equal(canPress(S.engine), false);
  assert.equal(S.preview[PRESS_ROUTE], undefined);
  assert.match(draw(), /<a class="btn sm" data-open-page href="https:\/\/e\.example\/p\/abc" target="_blank"/);
  assert.doesNotMatch(draw(), /data-act="pageopen"/);
});

test('the Needs page, the graph and the answer sheet draw the same control', () => {
  setup({});
  const a = { t, q: pageQ, outcome: null, at: 1 }, ctl = /<button[^>]*data-open-page[^>]*data-act="pageopen"[^>]*data-id="X-1"[^>]*>Open page ↗<\/button>/;
  const needs = needsHtml([a], { sel: 'X-1', detail: { 'X-1': { id: 'X-1', entries: [] } }, pick: null, api: API, now: 1, preview: S.preview });
  const box = askNodeHtml(a, { pick: null, draft: '', api: API, preview: S.preview });
  const sheet = qaHtml(rounds([{ kind: 'question', round: 1, body: pageQ.body }]), { d: { id: 'X-1' }, now: 1, redo: {}, live: false, api: API, docs: {}, preview: S.preview });
  for (const h of [needs, box, sheet]) assert.match(h, ctl);
  assert.equal(needs.match(ctl)[0], sheet.match(ctl)[0].replace(/^/, ''));
});
