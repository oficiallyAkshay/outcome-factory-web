// One Open page control for each page, named by its title; the page's own entry file is no second link. The same in the Needs page,
// the graph's box and the ticket's answer sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { askNodeHtml, needsHtml, questionHeadHtml } from '../web/views/question.js';
import { qaHtml } from '../web/views/sheet.js';
import { rounds, attachments } from '../web/model/questions.js';

const API = 'http://127.0.0.1:7878';
const page = (title, name = 'index.html', hash = 'h-entry') => ({ url: `/p/${title}`, title, files: [{ name, hash, entry: true }, { name: 'style.css', hash: 'h-css' }] });
const atts = [{ name: 'index.html', hash: 'h-entry', type: 'text/html' }, { name: 'notes.html', hash: 'h-other', type: 'text/html' }];
const ask = body => ({ t: { id: 'X-1', title: 'Pick' }, q: { round: 1, body: { text: 'Which look?', ...body } }, outcome: null, at: Date.now() });
const views = body => {
  const a = ask(body);
  return {
    pane: needsHtml([a], { sel: 'X-1', detail: { 'X-1': { id: 'X-1', entries: [] } }, pick: null, api: API, now: Date.now() }),
    box: askNodeHtml(a, { pick: null, draft: '', api: API }),
    sheet: qaHtml(rounds([{ kind: 'question', round: 1, body: a.q.body }]), { d: { id: 'X-1' }, now: Date.now(), redo: {}, live: false, api: API, docs: {} }),
  };
};
const count = (h, re) => (h.match(re) ?? []).length;

test('the page entry file is no file link; another HTML attachment stays one', () => {
  const body = { page: page('Home'), attachments: atts };
  const fs = attachments({ body }, API);
  assert.equal(fs.find(f => f.name === 'index.html').entry, true);
  assert.equal(fs.find(f => f.name === 'notes.html').entry, undefined);
  for (const [where, h] of Object.entries(views(body))) {
    if (where === 'sheet') continue; // the sheet draws no file links
    assert.equal(count(h, /data-open-page/g), 1, `${where}: one control`);
    assert.doesNotMatch(h, />index\.html</, `${where}: no link to the entry file`);
    assert.match(h, />notes\.html</, `${where}: the other file stays`);
  }
});

test('with no hash from the engine the entry matches by file name', () => {
  const body = { page: { url: '/p/a', title: 'Home', entry: 'index.html' }, attachments: [{ name: 'index.html', hash: 'x1' }] };
  assert.equal(attachments({ body }, API)[0].entry, true);
});

test('a page whose entry differs from the attachment by hash is not matched', () => {
  const body = { page: page('Home'), attachments: [{ name: 'index.html', hash: 'other' }] };
  assert.equal(attachments({ body }, API)[0].entry, undefined);
});

test('two pages draw two controls with their titles, in every place', () => {
  const body = { page: page('First look'), pages: [page('Second look', 'two.html', 'h2')], attachments: [...atts, { name: 'two.html', hash: 'h2' }] };
  for (const [where, h] of Object.entries(views(body))) {
    assert.equal(count(h, /data-open-page/g), 2, `${where}: two controls`);
    assert.match(h, /<b>First look<\/b>/); assert.match(h, /<b>Second look<\/b>/);
  }
  assert.doesNotMatch(questionHeadHtml(ask(body), { api: API }), /two\.html/);
});

test('the three places agree on the controls', () => {
  const body = { page: page('First look'), pages: [page('Second look')], attachments: atts };
  const v = views(body), pick = h => h.match(/<a class="btn sm acc" data-open-page[^>]*>[^<]*<\/a>/g);
  assert.deepEqual(pick(v.box), pick(v.pane));
  assert.deepEqual(pick(v.sheet), pick(v.pane));
});

test('a page whose files are a path-to-hash map still hides its entry file link', () => {
  const body = { page: { url: '/p/Map', title: 'Map', entry: 'index.html', files: { 'index.html': 'h-entry', 'style.css': 'h-css' } }, attachments: atts };
  const fs = attachments({ body }, API);
  assert.equal(fs.find(f => f.name === 'index.html').entry, true);
  assert.equal(fs.find(f => f.name === 'notes.html').entry, undefined);
  const noEntryName = { page: { url: '/p/Map', title: 'Map', files: { 'index.html': 'h-entry' } }, attachments: atts };
  assert.equal(attachments({ body: noEntryName }, API).find(f => f.name === 'index.html').entry, true);
});
