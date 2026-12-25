import test from 'node:test';
import assert from 'node:assert/strict';
import { needsHtml } from '../web/views/question.js';
import { clampW, PANES, shareOf, widthAt, paneCss, initResize } from '../web/resize.js';
import { KEYS } from '../web/core/persist.js';

test('the question page shows no outcome box above the question', () => {
  const o = { id: 'OSS-11', title: 'run the sample review again on every repository', lines: [{ text: 'Every review reaches you for a pick', met: false }], kids: [] };
  const a = { t: { id: 'OSS-12', title: 'Gamma: full review' }, q: { round: 1, body: { text: 'The review found 2 things.', options: [] } }, outcome: o, at: Date.now() };
  const html = needsHtml([a], { sel: 'OSS-12', detail: { 'OSS-12': { entries: [] } } });
  assert.doesNotMatch(html, /class="goal"/);
  assert.doesNotMatch(html, /Every review reaches you for a pick/);
  assert.match(html, /The review found 2 things/);
});

test('every pane that opens at the right is resizable, within bounds', () => {
  assert.deepEqual(PANES.map(p => p[0]), ['.gside.q', '.gside', '.gsheet', '.split > .sheet']);
  assert.equal(clampW(100, 1600), 300);
  assert.equal(clampW(5000, 1600), 1480);
  assert.equal(clampW(640.4, 1600), 640);
});

test('a widened pane keeps its share of the window when the window is resized, and never covers the rest', () => {
  // dragged to 800 px in a 1600 px window: half the window
  const s = shareOf(800, 1600);
  assert.equal(s, 0.5);
  assert.equal(widthAt(s, 1600), 800);
  assert.equal(widthAt(s, 1000), 500); // a smaller window: the pane keeps half, not 800 px
  assert.equal(widthAt(s, 2400), 1200);
  assert.equal(widthAt(0.95, 1000), 880); // a wide share still leaves room for the content behind
  assert.equal(widthAt(0.5, 400), 280); // the room wins over the minimum in a very small window
  assert.equal(widthAt(0.1, 1600), 300); // the minimum
  assert.equal(paneCss(0.5), 'min(max(300px, 50vw), calc(100vw - 120px))');
});

test('a pane width kept in pixels before becomes a share, and the root gets a width that follows the window', () => {
  const store = new Map([[KEYS.paneW, JSON.stringify({ '--w-gside': 800, '--w-sheet': 0.25, '--w-gsheet': 'x' })]]);
  const props = {};
  const saved = { localStorage: globalThis.localStorage, document: globalThis.document, innerWidth: globalThis.innerWidth };
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  globalThis.document = { documentElement: { style: { setProperty: (k, v) => { props[k] = v; }, removeProperty: k => { delete props[k]; } }, classList: { add() {}, remove() {}, toggle() {} } } };
  globalThis.innerWidth = 1600;
  try {
    initResize();
    assert.deepEqual(JSON.parse(store.get(KEYS.paneW)), { '--w-gside': 0.5, '--w-sheet': 0.25 });
    assert.deepEqual(props, { '--w-gside': paneCss(0.5), '--w-sheet': paneCss(0.25) });
    assert.doesNotMatch(props['--w-gside'], /800px/);
  } finally { Object.assign(globalThis, saved); }
});

test('a child row keeps a solid background on hover and focus, so the stacked layers never show through', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  for (const sel of ['.oc-kid:hover', '.oc-kid.focus']) {
    const rule = css.match(new RegExp(sel.replace(/[.:]/g, m => '\\' + m) + ' \\{([^}]*)\\}'))[1];
    assert.doesNotMatch(rule, /background:rgba\(/, sel);
  }
});
