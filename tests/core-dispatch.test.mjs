import test from 'node:test';
import assert from 'node:assert/strict';
import { createDispatcher, parseAct } from '../web/core/dispatch.js';

const el = (act, data = {}) => ({ dataset: { act, ...data }, tagName: 'BUTTON' });
const ev = (target, extra = {}) => ({ target: { closest: sel => (sel === '[data-act]' ? target : null) }, preventDefault() { this.prevented = true; }, ...extra });

test('an action string is split at the first colon: the name, the rest, and the rest as parts', () => {
  assert.deepEqual(parseAct('back'), { name: 'back', arg: '', args: [] });
  assert.deepEqual(parseAct('gpick:T-1:a:b'), { name: 'gpick', arg: 'T-1:a:b', args: ['T-1', 'a', 'b'] });
  assert.deepEqual(parseAct('rail:done'), { name: 'rail', arg: 'done', args: ['done'] });
  assert.deepEqual(parseAct(undefined), { name: '', arg: '', args: [] });
});

test('a click runs the handler of its action name with the arguments, the element and its data-* values', () => {
  const d = createDispatcher(), got = [];
  d.register('gpick', c => got.push([c.name, c.arg, c.args, c.el.dataset.for, c.data.for]));
  const target = el('gpick:T-1:k:1', { for: 'T-9' });
  assert.equal(d.dispatch('click', ev(target)), true);
  assert.deepEqual(got, [['gpick', 'T-1:k:1', ['T-1', 'k', '1'], 'T-9', 'T-9']]);
});

test('each event type has its own actions: a submit action is not a click action', () => {
  const d = createDispatcher(), got = [];
  d.register('answer', () => got.push('click'));
  d.register('answer', () => got.push('submit'), 'submit');
  d.dispatch('submit', ev(el('answer')));
  d.dispatch('click', ev(el('answer')));
  assert.deepEqual(got, ['submit', 'click']);
  assert.throws(() => d.register('answer', () => {}), /twice/, 'a name is registered once per type');
  assert.throws(() => d.register('x', () => {}, 'wheel'), /Unknown event type/);
});

test('a handler that answers false hands the click on to the fallbacks; an unknown action goes there too', () => {
  const d = createDispatcher(), got = [];
  d.register('runs', () => false);
  d.fallback(c => { got.push(['fallback', c.act]); return false; });
  d.fallback(c => { got.push(['row', c.act]); return true; });
  d.fallback(() => { got.push('never'); });
  assert.equal(d.dispatch('click', ev(el('runs:x'))), true);
  assert.equal(d.dispatch('click', ev(el('nothing:here'))), true);
  assert.deepEqual(got, [['fallback', 'runs:x'], ['row', 'runs:x'], ['fallback', 'nothing:here'], ['row', 'nothing:here']]);
  // no action at all: the fallbacks still see the click
  assert.equal(d.dispatch('click', { target: { closest: () => null } }), true);
});

test('there is one real listener per event type, however many features register; hooks all run; capture hooks are bound apart', () => {
  const d = createDispatcher(), added = [];
  const doc = { addEventListener: (type, fn, capture) => added.push([type, !!capture, fn]) };
  const seen = [];
  d.on('input', () => seen.push('a'));
  d.on('input', () => seen.push('b'));
  d.on('keydown', () => seen.push('mm'), { capture: true });
  d.install(doc);
  d.on('input', () => seen.push('c')); // registered after install: still one listener
  d.register('x', () => seen.push('act'), 'input');
  const count = (type, capture) => added.filter(a => a[0] === type && a[1] === capture).length;
  for (const t of ['click', 'input', 'change', 'submit', 'keydown', 'pointerdown']) assert.equal(count(t, false), 1, t);
  assert.equal(count('keydown', true), 1);
  const inputListener = added.find(a => a[0] === 'input' && !a[1])[2];
  inputListener(ev(el('x')));
  assert.deepEqual(seen, ['act', 'a', 'b', 'c'], 'the action first, then every hook, in the order registered');
  added.find(a => a[0] === 'keydown' && a[1])[2]({ target: {} });
  assert.deepEqual(seen.slice(4), ['mm']);
});

test('a submit never reloads the page: the listener prevents the default even when no action takes it', () => {
  const d = createDispatcher(), added = [];
  d.install({ addEventListener: (type, fn) => added.push([type, fn]) });
  const e = { target: { closest: () => null }, preventDefault() { this.prevented = true; } };
  added.find(a => a[0] === 'submit')[1](e);
  assert.equal(e.prevented, true);
});
