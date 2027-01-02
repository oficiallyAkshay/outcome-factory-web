// A data-tip of plain words opens no table and throws nothing; a data-tip table still opens (web/ctl/waiting.js).
import test from 'node:test';
import assert from 'node:assert/strict';

const made = [];
const el = tag => ({ tag, children: [], style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, remove() { made.splice(made.indexOf(this), 1); }, getBoundingClientRect: () => ({ left: 100, right: 140, top: 50, width: 40 }) });
globalThis.document = { createElement: el, body: { append: n => made.push(n) }, addEventListener() {} };
globalThis.innerWidth = 1000; globalThis.innerHeight = 800;
const { openTip, closeTip } = await import('../web/ctl/waiting.js');
const hover = tip => ({ target: { closest: () => ({ dataset: { tip }, getBoundingClientRect: () => ({ left: 100, right: 140, top: 50 }) }) } });

test('a tip of plain words opens no table and throws nothing', () => {
  for (const words of ['Remove sign', 'Add stop sign', '[not json', '{"a":1}', '[1,2]']) assert.doesNotThrow(() => openTip(hover(words)), words);
  assert.equal(made.length, 0);
});

test('a tip table opens with a name and a value for each row', () => {
  openTip(hover(JSON.stringify([['Started', '3 min ago'], ['Ended', 'now']])));
  assert.equal(made.length, 1);
  assert.deepEqual(made[0].children.map(c => c.textContent), ['Started', '3 min ago', 'Ended', 'now']);
  closeTip();
  assert.equal(made.length, 0);
});
