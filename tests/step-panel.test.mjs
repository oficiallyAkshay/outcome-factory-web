// The step panel assembled (web/card/step-panel.js in web/card/hover.js): an open Edits list stays open over redraws, the ring says
// whether a check reads or waits, Edit is reached by keyboard, and the markup does not change with the clock.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml } from '../web/card/view.js';
import { stepPanelHtml } from '../web/card/step-panel.js';
import { markHtml } from '../web/ui/marks.js';
import { cardModel } from './helpers/ctx.mjs';
import { ticker } from '../web/card/tick.js';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8'));
const d = n => Date.UTC(2026, 11, n, 14, 0);
const edit = (at, number) => ({ by: 'owner', at, changes: [{ field: 'target', from: { comparison: '<', number: 3, unit: 'seconds' }, to: { comparison: '<', number, unit: 'seconds' } }] });
const tp = { ...LIVE.waiting, edits: [edit(d(15), 2.5), edit(d(16), 2)] };
const tickets = [
  { id: 'P', parent: null, stage: 'ready', title: 'Faster checkout', updated: 1, body: 'Done when\n- Checkout opens fast\n',
    lines: [{ line: 1, text: 'Checkout opens fast', state: 'open', proof: tp.proof, locked: false, waitsFor: 0, nextCheck: d(20), typedProof: tp, parents: [] }] },
  { id: 'T-1', parent: 'P', stage: 'done', title: 'Cache the cart call', updated: 1, line: 1 }];
const by = Object.fromEntries(outcomes(tickets).map(o => [o.id, o]));
const model = () => cardModel(by.P, by);
const line = () => model().lines[0];

after(() => ticker.stop()); // a card with a time on it keeps the page's one tick running

test('the panel\'s html is the same one second later, on every tab', t => {
  const real = Date.now;
  t.after(() => { Date.now = real; });
  for (const tab of ['work', 'proof', 'timeline']) {
    Date.now = () => d(19);
    const a = stepPanelHtml(line(), { tab });
    Date.now = () => d(19) + 1000;
    assert.equal(stepPanelHtml(line(), { tab }), a, tab);
  }
});

test('a check the engine gives no phase for waits for its turn: no light turns and no word says it is read now', () => {
  const l = { ...line(), card: { ...line().card, next: { kind: 'running', at: d(19) } } };
  for (const h of [stepPanelHtml(l), stepPanelHtml(l, { tab: 'timeline' }), markHtml(l)]) assert.doesNotMatch(h, /oc-fp run |Checking now/);
  assert.match(stepPanelHtml(l), /Queued/);
});

test('the timeline says when it was checked, how often and what the check does now, as the Proof tab does', () => {
  const h = stepPanelHtml({ ...line(), card: { ...line().card, next: { kind: 'running', phase: 'queued' } } }, { tab: 'timeline' });
  assert.match(h, /lx-meta/); assert.match(h, /Queued/);
});

test('the ring: golden while a check reads, grey and still while one waits for its turn, none otherwise', () => {
  const l = next => ({ ...line(), card: { ...line().card, next } });
  const cls = h => h.match(/class="oc-fp ([a-z -]+)"/)[1];
  for (const [next, ring] of [[{ kind: 'running', phase: 'running' }, 'run'], [{ kind: 'running' }, 'queue'], [{ kind: 'running', phase: 'queued' }, 'queue'], [{ kind: 'running', phase: 'held' }, 'queue'], [{ kind: 'running', holds: 'the run is off' }, 'queue']]) {
    for (const h of [stepPanelHtml(l(next)), markHtml(l(next))]) {
      assert.equal(cls(h), `${ring} fp-wait`, JSON.stringify(next));
      assert.match(h, /<svg class="lx-ring"/);
    }
  }
  for (const next of [null, { kind: 'clock', at: d(20) }, { kind: 'event', event: 'pr-merged' }]) assert.doesNotMatch(stepPanelHtml(l(next)), /lx-ring/, JSON.stringify(next));
  assert.equal(cls(stepPanelHtml(line(), { check: { busy: true, since: d(19) } })), 'run fp-wait', 'your Check now rings at once');
  assert.doesNotMatch(markHtml({ ...l({ kind: 'running' }), proof: 'met' }), /lx-ring/, 'a met proof is not being checked');
  const css = readFileSync(new URL('../web/step-panel.css', import.meta.url), 'utf8');
  assert.match(css, /\.oc-fp\.queue \.lx-ring \.p \{ display:none \}/);
  assert.match(css, /prefers-reduced-motion:reduce\) \{ \.lx-ring \.p \{ animation:none \} \}/);
});

// The page's hover, with the card of one outcome on it.
async function opened() {
  const dom = makeDom('<div id="root"></div>');
  dom.install();
  globalThis.addEventListener ??= dom.window.addEventListener.bind(dom.window);
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800 });
  const { dispatcher } = await import('../web/core/dispatch.js');
  const hover = await import('../web/card/hover.js');
  dispatcher.install(dom.document);
  hover.attachCards(() => ({ get: id => (id === 'P' ? model() : undefined) }));
  const { document } = dom;
  document.getElementById('root').innerHTML = cardHtml(model());
  const ev = (el, type, extra = {}) => { const e = new dom.window.Event(type, { bubbles: true, cancelable: true }); Object.assign(e, extra); el.dispatchEvent(e); return e; };
  const row = document.querySelector('.oc-row[data-line]');
  row.focus(); ev(row, 'focusin');
  return { document, row, ev, hover, tip: () => document.querySelector('.oc-tk-tip.oc-lt') };
}

test('an open Edits list stays open over ten redraws, on its own node, and Edit is reached by keyboard', async () => {
  const { document, row, ev, hover, tip } = await opened();
  const edits = () => tip().querySelector('.lx-edits');
  const list = edits();
  assert.ok(!list.hasAttribute('open'), 'closed until asked');
  list.setAttribute('open', '');
  for (let i = 1; i <= 10; i++) {
    tp.reason = `held since 2026-12-14 14:${String(i).padStart(2, '0')}`; // a fact that changes, so the box is drawn again
    hover.refreshLineCard();
    assert.ok(edits() === list, `redraw ${i}: the same node`);
    assert.ok(edits().hasAttribute('open'), `redraw ${i}: still open`);
  }
  // Edit: Tab from the line goes into the panel, the chosen tab first, and Edit is the next button after it.
  row.focus();
  assert.ok(ev(row, 'keydown', { key: 'Tab' }).defaultPrevented, 'Tab from the line is taken into the panel');
  assert.equal(document.activeElement.dataset.tab, 'proof');
  const order = [...tip().querySelectorAll('button')].filter(b => b.getAttribute('tabindex') !== '-1');
  const next = order[order.indexOf(document.activeElement) + 1];
  assert.equal(next.dataset.act, 'pedit:open');
  assert.equal(next.getAttribute('aria-label'), 'Edit proof');
  next.focus(); hover.refreshLineCard();
  assert.ok(document.activeElement === next, 'a redraw keeps the focus on it');
});
