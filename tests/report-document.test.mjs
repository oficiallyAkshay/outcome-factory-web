// A question that carries a report shows its title, opens it in place as Markdown and downloads the .md file, in every view of the
// question: the Needs page, the graph's question box and pane, and the ticket view.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { makeEnv } from './fe-env.mjs';
import { S, flush } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { documents, fileKind } from '../web/model/questions.js';
import { markdown } from '../web/ui/markdown.js';
import { askNodeHtml, needsHtml, qMedia } from '../web/views/question.js';
import { sheetHtml } from '../web/views/sheet.js';
import '../web/ctl/answer.js';

const HASH = 'a'.repeat(64);
const DOC = { hash: HASH, name: 'install plan.md', type: 'text/markdown', title: 'How the install works' };
const q = { round: 1, body: { text: 'What should happen with the report?', choices: [{ label: 'Build it', description: '2 days' }, { label: 'Keep it', description: 'nothing' }], attachments: [DOC] } };
const ask = { t: { id: 'X-1', title: 'plan' }, q, at: 1 };
const HREF = `/api/blobs/${HASH}?name=install%20plan.md`;

const views = docs => ({
  'the question box and the graph pane': askNodeHtml(ask, { docs }),
  'the Needs page': needsHtml([ask], { sel: 'X-1', detail: { 'X-1': { entries: [] } }, docs, now: 1 }),
  'the ticket view': sheetHtml({ id: 'X-1', stage: 'waiting', entries: [{ kind: 'question', round: 1, at: 1, body: q.body }] }, { now: 1, docs, ctx: { byId: {} } }),
});

test('a document attachment shows its title, a Read button and a Download link to the named file, in every view of the question', () => {
  assert.equal(fileKind(DOC), 'document');
  assert.equal(documents(q)[0].href, HREF);
  for (const [where, html] of Object.entries(views({}))) {
    assert.match(html, /How the install works/, where);
    assert.ok(html.includes(`data-act="doc:${HASH}:install plan.md" aria-expanded="false">Read<`), where);
    assert.ok(html.includes(`href="${HREF}" download="install plan.md"`), where);
    assert.equal((html.match(/class="qdoc"/g) ?? []).length, 1, `${where}: once`);
  }
  assert.doesNotMatch(qMedia(q), /blobs/, 'it is not also a loose file link');
});

test('an opened document is read in place as rendered Markdown, in every view', () => {
  const docs = { [HASH]: { open: true, text: '# Plan\n\n| a | b |\n|---|---|\n| 1 | 2 |\n' } };
  for (const [where, html] of Object.entries(views(docs))) assert.match(html, /<div class="md"[^>]*><h2>Plan<\/h2><div class="md-t"><table>/, where);
});

test('Read fetches the text once and shows it; Download in a browser is left to the link', async () => {
  const env = makeEnv({ [`GET blobs/${HASH}`]: '# Plan' });
  const dom = makeDom(`<button id="r" data-act="doc:${HASH}:p.md">Read</button><a id="d" href="#" data-act="docsave:${HASH}:p.md">Download</a>`);
  dom.install();
  dispatcher.install(dom.document);
  const click = id => { const e = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }); dom.document.getElementById(id).dispatchEvent(e); return e; };
  const settle = async () => { await new Promise(r => setImmediate(r)); flush(); };
  click('r'); await settle();
  assert.deepEqual({ open: S.docs[HASH].open, text: S.docs[HASH].text }, { open: true, text: '# Plan' });
  click('r'); click('r'); await settle();
  assert.equal(env.sent('GET', /^blobs\//).length, 1);
  assert.equal(env.sent('GET', /^blobs\//)[0].path, `blobs/${HASH}?name=p.md`);
  assert.equal(click('d').defaultPrevented, false);

  // In an app that cannot save, the text goes to the clipboard and the card says why.
  const copied = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: t => copied.push(t) } } });
  globalThis.webkit = { messageHandlers: { of: { postMessage: () => assert.fail('an old app cannot save') } } };
  try {
    assert.equal(click('d').defaultPrevented, true);
    assert.deepEqual(copied, ['# Plan']);
    assert.match(S.docs[HASH].said, /Update the app/);
    // An app that can save gets the name and the text.
    const posted = [];
    globalThis.webkit.messageHandlers.of.postMessage = m => posted.push(m);
    globalThis.ofSaves = true;
    click('d');
    assert.deepEqual(posted, [{ type: 'save', name: 'p.md', text: '# Plan' }]);
  } finally { delete globalThis.webkit; delete globalThis.ofSaves; }
});

test('the Mac app says it can save and writes into Downloads with no panel over its window', () => {
  const main = readFileSync(new URL('../mac/main.swift', import.meta.url), 'utf8');
  assert.match(main, /window\.ofSaves = true/);
  assert.match(main, /\.downloadsDirectory/);
  assert.doesNotMatch(main, /NSSavePanel/);
});

test('Markdown is escaped and only http and https links are made', () => {
  const html = markdown('<script>x</script> [a](javascript:alert(1)) [b](https://example.com/?q="><i>) ![c](data:image/png;base64,AA) [d](<http://example.com/x y>)\n\n`<img src=x onerror=1>`\n\n```\n<b>\n```\n| <u> |\n|---|\n| ok |');
  assert.doesNotMatch(html, /<script|<img|<b>|<u>|<i>|javascript:|href="data:/);
  assert.deepEqual([...html.matchAll(/href="([^"]*)"/g)].map(m => m[1]), ['https://example.com/?q=&quot;&gt;&lt;i', 'http://example.com/x y'], 'an address is escaped in its attribute');
  assert.match(markdown('see https://example.com/a.'), /<a href="https:\/\/example\.com\/a" target="_blank" rel="noopener noreferrer">https:\/\/example\.com\/a<\/a>\./);
});

test('Markdown reads headings, lists inside lists, quotes, rules, emphasis and numbered steps', () => {
  assert.equal(markdown('## Two\n\n- a\n  - b\n- c\n\n1. one\n2. two\n\n> said\n\n---\n**bold** and *thin*, snake_case_name'),
    '<h3>Two</h3><ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><ol><li>one</li><li>two</li></ol><blockquote><p>said</p></blockquote><hr><p><strong>bold</strong> and <em>thin</em>, snake_case_name</p>');
});
