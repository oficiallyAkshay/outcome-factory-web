import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { multiPickHtml, qMedia } from '../web/views/question.js';

test('a pick of several shows each choice its own picture, and the page opens a picture over itself', () => {
  const q = { body: { multi: true, choices: [{ label: 'One', image: 'data:image/png;base64,AA' }, { label: 'Two' }] } };
  assert.match(multiPickHtml(q, 'T-1', undefined), /<img class="oimg" src="data:image\/png;base64,AA"/);
  assert.match(readFileSync(new URL('../web/app.js', import.meta.url), 'utf8'), /attachZoom\(document\)/);
});

test('choices with their own pictures show no loose picture above them', () => {
  const q = { body: { multi: true, choices: [{ label: 'One', image: 'data:image/png;base64,AA' }], attachments: [{ hash: 'a'.repeat(64), name: 'f01.png', type: 'image/png' }] } };
  assert.equal(qMedia(q).includes('<img'), false);
});

test('a question\'s attached pictures step with the arrows, in the order shown, and stop at the first and last', async () => {
  const { makeDom } = await import('./helpers/dom.mjs');
  const { needsHtml } = await import('../web/views/question.js');
  const { attachZoom } = await import('../web/ui/zoom.js');
  const h = n => n.repeat(64);
  const q = { body: { question: 'Which look?', attachments: ['a', 'b', 'c'].map(n => ({ hash: h(n), name: `${n}.png`, type: 'image/png' })) } };
  const html = needsHtml([{ t: { id: 'T-1', title: 'Look' }, q }], { sel: 'T-1', detail: { 'T-1': { entries: [] } } });
  const { document: doc, window } = makeDom('<div id="r"></div>');
  doc.getElementById('r').innerHTML = html;
  const moved = [];
  doc.addEventListener('keydown', e => moved.push(e.key)); // the pager and the graph listen past the picture
  attachZoom(doc, { inApp: true });
  const pics = doc.querySelectorAll('#r img');
  assert.equal(pics.length, 3);
  pics[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const shown = () => doc.querySelector('.zoom img').src;
  const key = k => doc.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  assert.equal(shown(), `/api/blobs/${h('b')}`);
  assert.equal(doc.querySelector('.zoom .zcap').textContent, 'b.png · 2 of 3');
  key('ArrowRight'); assert.equal(shown(), `/api/blobs/${h('c')}`);
  key('ArrowRight'); assert.equal(shown(), `/api/blobs/${h('c')}`, 'the last picture stays: no wrap');
  key('ArrowLeft'); assert.equal(shown(), `/api/blobs/${h('b')}`);
  key('ArrowLeft'); assert.equal(shown(), `/api/blobs/${h('a')}`);
  key('ArrowLeft'); assert.equal(shown(), `/api/blobs/${h('a')}`, 'the first picture stays: no wrap');
  assert.deepEqual(moved, [], 'no arrow reaches the pager or the graph while a picture is open');
  key('Escape');
  assert.equal(doc.querySelector('.zoom'), null);
});

const clickOn = (window, el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
const keyOn = (window, doc, k) => doc.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

test('the arrows go on from one choice\'s last picture to the next choice\'s first, and stop at the question\'s last', async () => {
  const { makeDom } = await import('./helpers/dom.mjs');
  const { needsHtml } = await import('../web/views/question.js');
  const { attachZoom } = await import('../web/ui/zoom.js');
  const pic = n => `data:image/png;base64,${n}`;
  const q = { body: { question: 'Which look?', choices: [
    { label: 'One', images: [{ src: pic('A1'), label: 'a1' }, { src: pic('A2'), label: 'a2' }] },
    { label: 'Two', images: [{ src: pic('B1'), label: 'b1' }, { src: pic('B2'), label: 'b2' }] },
  ] } };
  const html = needsHtml([{ t: { id: 'T-1', title: 'Look' }, q }], { sel: 'T-1', detail: { 'T-1': { entries: [] } } });
  const { document: doc, window } = makeDom('<div id="r"></div>');
  doc.getElementById('r').innerHTML = html;
  attachZoom(doc, { inApp: true });
  const pics = doc.querySelectorAll('#r img.oimg');
  assert.equal(pics.length, 4);
  assert.equal(doc.querySelectorAll('#r .ogrid').length, 2, 'each choice has its own row of pictures');
  clickOn(window, pics[1]);
  const shown = () => doc.querySelector('.zoom img').src;
  assert.equal(shown(), pic('A2'));
  assert.equal(doc.querySelector('.zoom .zcap').textContent, 'a2 · 2 of 4');
  keyOn(window, doc, 'ArrowRight'); assert.equal(shown(), pic('B1'), 'the next choice\'s first picture');
  keyOn(window, doc, 'ArrowRight'); assert.equal(shown(), pic('B2'));
  keyOn(window, doc, 'ArrowRight'); assert.equal(shown(), pic('B2'), 'the question\'s last picture stays');
  keyOn(window, doc, 'ArrowLeft'); keyOn(window, doc, 'ArrowLeft'); assert.equal(shown(), pic('A2'));
});

test('a picture opened from an answer\'s stored-file link steps through that answer\'s other pictures', async () => {
  const { makeDom } = await import('./helpers/dom.mjs');
  const { attachZoom } = await import('../web/ui/zoom.js');
  const { markdown } = await import('../web/ui/markdown.js');
  const api = 'http://127.0.0.1:4321', b = n => `${api}/api/blobs/${n.repeat(64)}`;
  const text = `Before: [before.png](${b('a')}), the log: [run.txt](${b('t')}), after: [after.png](${b('c')}).`;
  const { document: doc, window } = makeDom(`<p>Other: <a href="${b('d')}">other.png</a></p><div class="md">${markdown(text)}</div>`);
  attachZoom(doc, { inApp: true });
  const links = doc.querySelectorAll('.md a');
  assert.equal(links.length, 3);
  clickOn(window, links[2]);
  const shown = () => doc.querySelector('.zoom img')?.src;
  assert.equal(shown(), b('c'));
  assert.equal(doc.querySelector('.zoom .zcap').textContent, 'after.png · 2 of 2', 'the text file and the picture outside the answer are not in the set');
  keyOn(window, doc, 'ArrowLeft'); assert.equal(shown(), b('a'));
  keyOn(window, doc, 'ArrowLeft'); assert.equal(shown(), b('a'), 'the first picture stays');
  keyOn(window, doc, 'ArrowRight'); assert.equal(shown(), b('c'));
  clickOn(window, links[1]);
  assert.equal(doc.querySelector('.zoom iframe')?.src, b('t'), 'a file that is not a picture still opens as a file');
});
