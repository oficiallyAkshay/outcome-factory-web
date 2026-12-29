// Stop sign and Edit layout are never on together: turning one on ends the other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import '../web/ctl/graph.js';
import { signMode } from '../web/ctl/pause.js';
import { dispatcher } from '../web/core/dispatch.js';
import { makeEnv, engineRoutes } from './fe-env.mjs';

const press = (act, dataset = {}) => dispatcher.dispatch('click', { target: { closest: sel => (sel === '[data-act]' ? { dataset: { act, ...dataset }, tagName: 'BUTTON' } : null) }, preventDefault() {}, stopPropagation() {} });
const modes = () => [!!S.gsign, !!S.garr.on];

test('Edit layout, then Stop sign, leaves only Stop sign on', () => {
  makeEnv(engineRoutes({ tickets: [] }));
  press('garr:on', { scope: 'all' });
  assert.deepEqual(modes(), [false, true]);
  signMode();
  assert.deepEqual(modes(), [true, false]);
});

test('Stop sign, then Edit layout, leaves only Edit layout on', () => {
  makeEnv(engineRoutes({ tickets: [] }));
  signMode(true);
  assert.deepEqual(modes(), [true, false]);
  press('garr:on', { scope: 'all' });
  assert.deepEqual(modes(), [false, true]);
});

test('turning Stop sign off leaves Edit layout as it was', () => {
  makeEnv(engineRoutes({ tickets: [] }));
  press('garr:on', { scope: 'all' });
  signMode(false);
  assert.deepEqual(modes(), [false, true]);
});
