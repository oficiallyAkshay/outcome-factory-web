// A card lights under the pointer and the rest is muted. The light ends when the pointer is gone, also when no `pointerout` tells the
// page: another app came to the front, the pointer left the window, or the card went from under it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { drawGraph } = await import('../web/graph/render.js'), { graphState } = await import('../web/graph/camera.js');
const { setHtml } = await import('../web/core/mount.js');
const d = dom.document, root = d.getElementById('root'), E = (t, o = {}) => new dom.window.MouseEvent(t, { bubbles: true, ...o });
const data = (b = 'ready') => ({ nodes: ['A', 'B', 'C'].map(k => ({ id: `o:${k}`, key: k, kind: 'outcome', stage: k === 'B' ? b : 'ready', title: k })), links: [] });
function mount(scope, opts = {}) {
  setHtml(root, '<div class="gcanvas" id="graph-canvas" data-own></div>');
  const box = d.getElementById('graph-canvas');
  Object.defineProperty(box, 'clientWidth', { value: 900, configurable: true }); Object.defineProperty(box, 'clientHeight', { value: 600, configurable: true });
  graphState.scopes.delete(scope);
  drawGraph(root, data(), { scope, ...opts });
  return { box, card: k => box.querySelector(`.gn[data-id="o:${k}"]`), muted: () => box.classList.contains('focus') };
}

const GONE = {
  'the window loses the focus': () => dom.window.dispatchEvent(new dom.window.Event('blur')),
  'the pointer leaves the window': () => d.documentElement.dispatchEvent(new dom.window.MouseEvent('pointerleave')),
  'the pointer leaves the canvas': box => box.dispatchEvent(new dom.window.MouseEvent('pointerleave')),
  'the pointer moves on empty canvas': box => box.dispatchEvent(E('pointermove', { clientX: 5, clientY: 5 }))
};
for (const [name, go] of Object.entries(GONE)) test(`the muting ends when ${name}`, () => {
  const { box, card, muted } = mount(`gone:${name}`);
  card('A').dispatchEvent(E('pointerover'));
  assert.ok(muted() && card('A').classList.contains('lit') && !card('B').classList.contains('lit'));
  go(box);
  assert.equal(muted(), false);
  card('A').dispatchEvent(E('pointermove', { clientX: 9, clientY: 9 })); // back on the same card: no new pointerover is needed
  assert.ok(muted(), 'the card lights again');
});

test('with a card picked, the picked card is the lit one again', () => {
  const { card, muted } = mount('picked', { sel: 'C' });
  card('A').dispatchEvent(E('pointerover'));
  GONE['the window loses the focus']();
  assert.ok(muted() && card('C').classList.contains('lit') && !card('A').classList.contains('lit'));
});

test('a board update under a still pointer: the next move lights the card again', () => {
  const { card, muted } = mount('update');
  card('A').dispatchEvent(E('pointerover'));
  drawGraph(root, data('running'), { scope: 'update' });
  card('A').dispatchEvent(E('pointermove', { clientX: 9, clientY: 9 }));
  assert.ok(muted() && card('A').classList.contains('lit'));
});
