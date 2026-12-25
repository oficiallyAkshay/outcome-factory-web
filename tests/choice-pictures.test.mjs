// A choice's pictures: in one grid at their true shape with their labels, a lone one the size of one in a set; an opened one zooms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { choicesHtml, multiPickHtml } from '../web/views/question.js';
import { attachZoom, zoomAt, toggleAt } from '../web/ui/zoom.js';

const P = n => `data:image/png;base64,${n}`;
const q = { body: { choices: [
  { label: 'Grid', images: [{ src: P('AA'), label: 'Light' }, { src: P('BB'), label: 'Dark' }, P('CC')] },
  { label: 'Strip', image: P('DD') },
  { label: 'Plain' }] } };

test('a choice shows its pictures in a grid, each with its label; a lone picture is in the same grid', () => {
  for (const html of [choicesHtml(q, 'T-1', { page: true }), multiPickHtml({ body: { ...q.body, multi: true } }, 'T-1')]) {
    assert.match(html, /<span class="ogrid"><span class="ofig"><img class="oimg" src="data:image\/png;base64,AA" alt="Light" loading="lazy"><span class="ocap">Light<\/span><\/span><span class="ofig"><img class="oimg" src="data:image\/png;base64,BB" alt="Dark"/);
    assert.match(html, /<span class="ogrid"><span class="ofig"><img class="oimg" src="data:image\/png;base64,DD"/);
    assert.equal((html.match(/class="oimg"/g) ?? []).length, 4);
  }
});

test('no choice picture is squeezed into a strip or cropped: columns of 240 px or more, each picture whole and capped', () => {
  const css = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.ogrid, \.qpics \{ display:grid; grid-template-columns:repeat\(auto-fill, minmax\(min\(240px, 100%\), 1fr\)\)/);
  assert.match(css, /\.ogrid img, \.qpics img, \.att img \{ display:block; width:auto; height:auto; max-width:min\(100%, 420px\); max-height:360px \}/);
  assert.doesNotMatch(css, /\.oimg \{[^}]*object-fit:cover/);
});

test('zoom keeps the point under the pointer still, stays between fit and ten times, and a click toggles fit and full size', () => {
  const rect = { left: 100, top: 50, width: 400 };
  const z = zoomAt({ s: 1, x: 0, y: 0 }, 2, 300, 150, rect);
  assert.deepEqual(z, { s: 2, x: -200, y: -100 }); // (300-100)*2 - 200 + 100 = 300: the point stays at 300
  assert.deepEqual(zoomAt(z, 0.5, 0, 0, rect), { s: 1, x: 0, y: 0 });
  assert.equal(zoomAt(z, 99, 0, 0, rect).s, 10);
  assert.equal(toggleAt({ s: 1, x: 0, y: 0 }, 1600, 100, 50, rect).s, 4); // a 1600 px picture drawn 400 wide opens at its own pixels
  assert.equal(toggleAt({ s: 1, x: 0, y: 0 }, 300, 100, 50, rect).s, 2); // a small one doubles
  assert.deepEqual(toggleAt({ s: 4, x: 5, y: 5 }, 1600, 0, 0, rect), { s: 1, x: 0, y: 0 });
});

test('opening a picture never picks the choice; click zooms, scroll zooms, drag moves, arrows step, Esc closes', () => {
  const { document: doc, window } = makeDom('<div id="r"></div>');
  const r = doc.getElementById('r');
  r.innerHTML = choicesHtml(q, 'T-1', { page: true });
  const picked = [];
  doc.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) picked.push(b.dataset.act); });
  attachZoom(doc, { inApp: false });
  const ev = (el, type, init = {}) => el.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
  ev(r.querySelectorAll('img.oimg')[1], 'click');
  assert.deepEqual(picked, []);
  let box = doc.querySelector('.zoom'), img = box.querySelector('img');
  assert.equal(img.src, P('BB'));
  assert.equal(box.querySelector('.zcap').textContent, 'Dark · 2 of 3');
  img.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 225 });
  ev(img, 'click', { clientX: 0, clientY: 0 });
  assert.equal(img.style.transform, 'translate(0px, 0px) scale(2)');
  ev(img, 'pointerdown', { clientX: 10, clientY: 10 }); ev(img, 'pointermove', { clientX: 30, clientY: 15 }); ev(img, 'pointerup');
  assert.equal(img.style.transform, 'translate(20px, 5px) scale(2)');
  ev(img, 'click'); // the click that ends a drag leaves the zoom as it is
  assert.equal(img.style.transform, 'translate(20px, 5px) scale(2)');
  ev(img, 'click', { clientX: 0, clientY: 0 });
  assert.equal(img.style.transform, '');
  ev(img, 'wheel', { deltaY: -100, clientX: 0, clientY: 0 });
  assert.match(img.style.transform, /scale\(1\.2/);
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
  box = doc.querySelector('.zoom');
  assert.equal(box.querySelector('img').src, P('CC'));
  assert.equal(box.querySelector('.zcap').textContent, '3 of 3');
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
  assert.equal(doc.querySelector('.zoom img').src, P('CC')); // the last picture stays: the arrows do not wrap
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  assert.equal(doc.querySelector('.zoom'), null);
  assert.deepEqual(picked, []);
});
