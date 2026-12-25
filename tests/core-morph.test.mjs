// morph (core/morph.js) through setHtml, on the test DOM: keyed rows keep their node, focus and typing; an island the page owns
// (data-own, the graph canvas) keeps what the page drew inside it and the classes it set.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setHtml } from '../web/core/mount.js';
import { makeDom } from './helpers/dom.mjs';

const row = (id, v = '') => `<li data-id="${id}"><span>${id}</span><input class="f" value="${v}"></li>`;

test('a keyed row keeps its node, its focus and what is typed in it when a row is inserted above it', () => {
  const { document: d } = makeDom('<div id=root></div>');
  const root = d.getElementById('root');
  setHtml(root, `<ul>${row('B')}${row('C')}</ul>`);
  const b = root.querySelector('[data-id="B"]'), c = root.querySelector('[data-id="C"]'), input = b.querySelector('input');
  input.focus(); input.value = 'typed';
  setHtml(root, `<ul>${row('A')}${row('B')}${row('C')}</ul>`);
  const ids = [...root.querySelectorAll('li')].map(li => li.dataset.id);
  assert.deepEqual(ids, ['A', 'B', 'C']);
  assert.equal(root.querySelector('[data-id="B"]'), b, 'B is the same node');
  assert.equal(root.querySelector('[data-id="C"]'), c, 'C is the same node');
  assert.equal(d.activeElement, input, 'the focus stays on B\'s field');
  assert.equal(input.value, 'typed', 'the typed text stays with B');
  assert.equal(root.querySelector('[data-id="A"] input').value, '', 'the new row has its own empty field');
});

test('keyed rows that swap places keep their nodes; a removed keyed row goes; unkeyed children still match in order', () => {
  const { document: d } = makeDom('<div id=root></div>');
  const root = d.getElementById('root');
  setHtml(root, '<p>head</p><div data-key="x">X</div><div data-key="y">Y</div><i>tail</i>');
  const [p, x, y, i] = root.children;
  setHtml(root, '<p>head 2</p><div data-key="y">Y</div><div data-key="x">X</div><i>tail</i>');
  assert.deepEqual([...root.children], [p, y, x, i]);
  assert.equal(p.textContent, 'head 2');
  setHtml(root, '<p>head 2</p><div data-key="x">X</div><i>tail</i>');
  assert.deepEqual([...root.children], [p, x, i]);
  assert.equal(y.isConnected, false);
});

test('an element marked data-own keeps its children and the classes the page set; its markup attributes still follow', () => {
  const { document: d } = makeDom('<div id=root></div>');
  const root = d.getElementById('root');
  setHtml(root, '<section><div class="gcanvas" id="graph-canvas" data-own aria-label="One"></div><b>1</b></section>');
  const box = d.getElementById('graph-canvas');
  const world = d.createElement('div'); world.className = 'gworld'; box.append(world);
  box.classList.add('dim'); box.classList.add('find'); box.style.backgroundPosition = '3px 4px';
  setHtml(root, '<section><div class="gcanvas" id="graph-canvas" data-own aria-label="Two"></div><b>2</b></section>');
  assert.equal(d.getElementById('graph-canvas'), box, 'the same canvas');
  assert.equal(box.firstElementChild, world, 'what the page drew inside stays');
  assert.ok(box.classList.contains('dim') && box.classList.contains('find') && box.classList.contains('gcanvas'));
  assert.equal(box.getAttribute('aria-label'), 'Two');
  assert.equal(box.style.backgroundPosition, '3px 4px');
});
