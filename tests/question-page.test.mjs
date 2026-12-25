// A question with a page shows Open page by its title in the pane, the graph's box and the history; one without looks as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageOf, rounds } from '../web/model/questions.js';
import { questionHeadHtml, pageBtnHtml } from '../web/views/question.js';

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
