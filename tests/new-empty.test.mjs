// New outcome: an empty goal box is refused, never copied (picked). Copy prompt and Enter
// on the empty box copy nothing, turn the box edge the error colour and ask to fill it in; typing clears the refusal.
// Driven on the test DOM over a fake engine, through the real controllers.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { makeEnv, engineRoutes } from './fe-env.mjs';

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
const { S, onDraw, invalidate, blankForm } = await import('../web/core/store.js');
const { draw } = await import('../web/draw.js');
const { dispatcher } = await import('../web/core/dispatch.js');
const { applyRoute } = await import('../web/ctl/nav.js');
const { load } = await import('../web/ctl/load.js');
await import('../web/ctl/new.js');
await import('../web/ctl/dictate.js');
await import('../web/ctl/keys.js');
dispatcher.install(dom.document);
const realST = globalThis.setTimeout;
afterEach(() => new Promise(r => realST(r, 30)));

const $ = sel => dom.document.querySelector(sel);
const copied = [];
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: t => copied.push(t) } } });
async function open() {
  const env = makeEnv(engineRoutes({}));
  S.form = blankForm(); S.copied = null; S.goalEmpty = false; copied.splice(0);
  onDraw(draw);
  env.loc.hash = '#/new'; applyRoute(); await load();
  invalidate(); env.frame();
  return env;
}
const click = (env, el) => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); env.frame(); };
const enter = (env, el) => { const e = new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); el.dispatchEvent(e); env.frame(); return e; };
const refused = () => $('.pbox').classList.contains('empty') && /Fill this in first/.test($('.goal-empty')?.textContent ?? '') && $('#goal-text').getAttribute('aria-invalid') === 'true';

test('Copy prompt on an empty goal box copies nothing, marks the box and asks to fill it in', async () => {
  const env = await open();
  assert.equal(refused(), false, 'no refusal before you try');
  click(env, $('[data-act="copyprompt:direct"]'));
  assert.deepEqual(copied, [], 'nothing is copied');
  assert.doesNotMatch($('[data-act="copyprompt:direct"]').textContent, /Copied/);
  assert.ok(refused(), 'the box edge turns the error colour and asks to be filled');
});

test('Enter on an empty goal box adds no line and refuses the same way', async () => {
  const env = await open();
  const e = enter(env, $('#goal-text'));
  assert.ok(e.defaultPrevented, 'no new line goes in the empty box');
  assert.deepEqual(copied, []);
  assert.ok(refused());
});

test('typing clears the refusal, and a filled box copies its prompt', async () => {
  const env = await open();
  click(env, $('[data-act="copyprompt:direct"]'));
  const f = $('#goal-text');
  f.value = 'Invoices reach customers in their own currency';
  f.dispatchEvent(new dom.window.Event('input', { bubbles: true })); env.frame();
  assert.equal(refused(), false, 'the refusal goes as you type');
  click(env, $('[data-act="copyprompt:direct"]'));
  assert.match(copied.at(-1), /My goal: Invoices reach customers in their own currency/);
  const e = enter(env, $('#goal-text'));
  assert.equal(e.defaultPrevented, false, 'Enter in a filled box is a new line, as before');
});
