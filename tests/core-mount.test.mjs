import test from 'node:test';
import assert from 'node:assert/strict';
import { setHtml, setCls, setText, keepUi, restoreUi, fillTimes } from '../web/core/mount.js';
import { makeDom } from './helpers/dom.mjs';

// A page element with only its text nodes, enough for the in-place patch of a relative time.
const texts = html => html.split(/<[^>]*>/).filter(t => t.length).map(t => ({ nodeValue: t }));
function fakeEl() {
  const doc = {
    createElement: () => ({ set innerHTML(h) { this.content = { texts: texts(h) }; } }),
    createTreeWalker: root => { const list = root.texts; let i = 0; return { nextNode: () => list[i++] ?? null }; },
  };
  const el = { ownerDocument: doc, writes: 0, texts: [], set innerHTML(h) { this.writes++; this.texts = texts(h); }, get innerHTML() { return ''; } };
  return el;
}
globalThis.NodeFilter = { SHOW_TEXT: 4 };

test('the same HTML writes nothing', () => {
  const el = fakeEl();
  assert.equal(setHtml(el, '<b>Running</b>'), true);
  assert.equal(setHtml(el, '<b>Running</b>'), false);
  assert.equal(el.writes, 1);
});

test('a time is an empty span: setHtml fills it on the page clock, and a same-markup draw writes nothing', () => {
  const { document: d } = makeDom('<div id=root></div>');
  const el = d.getElementById('root');
  const html = '<p>Started <span class="tm" data-since="0" data-mode="ago"></span></p>';
  assert.equal(setHtml(el, html), true);
  assert.match(el.textContent, /Started \d+ days ago/, 'filled right after the write');
  const text = el.querySelector('.tm').firstChild;
  assert.equal(setHtml(el, html), false, 'the same markup: skipped');
  assert.equal(fillTimes(el, 5 * 60000), 1, 'one tick later one span changes');
  assert.equal(el.querySelector('.tm').textContent, '5 min ago');
  assert.equal(el.querySelector('.tm').firstChild, text, 'the same text node');
  assert.equal(setHtml(el, html + '<b>x</b>'), true);
  assert.notEqual(el.querySelector('.tm').textContent, '', 'a morph does not blank a filled time');
});

// Any other change is patched in place (core/morph.js), never a rebuild: the nodes that stay the same kind stay the same objects,
// so a click in a pane keeps the pane, its focus and what is typed.
test('a changed page is patched in place: the same nodes stay, a focused field keeps its text, only changed markup changes', () => {
  const { document: d } = makeDom('<div id=root></div>');
  const root = d.getElementById('root');
  assert.equal(setHtml(root, '<section class="pane"><input id="f" value="a"><button data-act="x">One</button></section>'), true);
  const pane = root.firstElementChild, input = d.getElementById('f'), btn = pane.querySelector('button');
  input.focus(); input.value = 'typed';
  assert.equal(setHtml(root, '<section class="pane on"><input id="f" value="b"><button data-act="y">Two</button><i>new</i></section>'), true, 'a change is a write');
  assert.equal(root.firstElementChild, pane, 'the pane is the same node'); assert.equal(pane.className, 'pane on');
  assert.equal(d.getElementById('f'), input, 'the field is the same node'); assert.equal(input.value, 'typed', 'a focused field keeps what is typed in it');
  assert.equal(pane.querySelector('button'), btn); assert.equal(btn.textContent, 'Two'); assert.equal(btn.dataset.act, 'y');
  assert.equal(pane.querySelector('i').textContent, 'new');
  setHtml(root, '<section class="pane"><p>gone</p></section>');
  assert.equal(root.firstElementChild, pane); assert.equal(pane.querySelector('input'), null, 'what is not in the new markup goes'); assert.equal(pane.innerHTML, '<p>gone</p>');
});

test('setCls and setText write only a change', () => {
  const el = { className: 'main', _n: 0, get textContent() { return this._t ?? ''; }, set textContent(v) { this._n++; this._t = v; } };
  setCls(el, 'main'); setCls(el, 'full'); assert.equal(el.className, 'full');
  setText(el, 'a'); setText(el, 'a'); setText(el, 'b'); assert.equal(el._n, 2);
});

test('a redraw gives back each pane\'s scroll, the focused field and its caret', () => {
  const pane = (top) => ({ scrollTop: top });
  const field = { id: 'g-ans', value: 'hello', selectionStart: 2, selectionEnd: 4, focused: 0, caret: null, focus() { this.focused++; }, setSelectionRange(a, b) { this.caret = [a, b]; } };
  const doc = { activeElement: field, getElementById: id => (id === 'g-ans' ? field : null) };
  const panes = [pane(120), pane(0)];
  const main = { querySelectorAll: () => panes };
  const k = keepUi(main, doc);
  assert.deepEqual(k, { scroll: [120, 0], focus: 'g-ans', sel: [2, 4] });
  panes[0].scrollTop = 0; field.value = 'hi';
  restoreUi(main, k, doc);
  assert.equal(panes[0].scrollTop, 120);
  assert.equal(field.focused, 1);
  assert.deepEqual(field.caret, [2, 2], 'a caret past the end of a shorter text lands at its end');
  const none = keepUi(main, { activeElement: null });
  assert.equal(none.focus, undefined);
  restoreUi(main, none, doc);
  assert.equal(field.focused, 1, 'nothing was focused, so nothing is');
});
