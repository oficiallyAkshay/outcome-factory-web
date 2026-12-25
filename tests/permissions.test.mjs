import { test } from 'node:test';
import assert from 'node:assert/strict';
import { permissionsHtml, permissionClick } from '../mac/onboarding/permissions.js';

const item = (state, extra = {}) => ({ id: 'notifications', name: 'Notifications', why: 'Lets Outcome Factory tell you when an outcome is done.', state, line: 'Not asked yet.',
  action: { op: 'permissionAsk', label: 'Allow Notifications' }, ...extra });

test('every state renders its name, why, line and a mark', () => {
  for (const s of ['ok', 'todo', 'denied', 'off', 'unneeded']) {
    const h = permissionsHtml([item(s)]);
    assert.match(h, /Notifications/); assert.match(h, /Lets Outcome Factory/); assert.match(h, /Not asked yet\./);
    assert.match(h, new RegExp(`ob-perm ${s}`));
    assert.match(h, /class="ob-mk (done|fail|ask|skip)"/);
  }
});

test('a button carries the op and the id; no action, no button', () => {
  const h = permissionsHtml([item('todo'), item('unneeded', { id: 'automation', action: undefined })]);
  assert.match(h, /data-perm-op="permissionAsk" data-perm-id="notifications">Allow Notifications</);
  assert.equal((h.match(/<button/g) || []).length, 1);
  assert.match(permissionsHtml([item('denied', { action: { op: 'permissionFix', label: 'Open Notification Settings' } })]), /data-perm-op="permissionFix"/);
});

test('an empty list reads as loading, in sentence case', () => {
  assert.match(permissionsHtml([]), /Reading what macOS allows/);
  assert.match(permissionsHtml(null), /^<div class="ob-busy"/);
});

test('text is escaped', () => {
  const h = permissionsHtml([item('todo', { name: '<b>x</b>', line: 'A "quote" & more', action: { op: 'permissionAsk', label: '<i>' } })]);
  assert.ok(!h.includes('<b>x</b>')); assert.match(h, /&lt;b&gt;x&lt;\/b&gt;/); assert.match(h, /&quot;quote&quot; &amp; more/);
});

test('a click on the button, or inside it, gives the op to send; elsewhere gives null', () => {
  const btn = { dataset: { permOp: 'permissionFix', permId: 'files' } };
  const inner = { closest: sel => (sel === '[data-perm-op]' ? btn : null) };
  btn.closest = sel => (sel === '[data-perm-op]' ? btn : null);
  assert.deepEqual(permissionClick(btn), { op: 'permissionFix', args: { id: 'files' } });
  assert.deepEqual(permissionClick(inner), { op: 'permissionFix', args: { id: 'files' } });
  assert.equal(permissionClick({ closest: () => null }), null);
  assert.equal(permissionClick(null), null);
  assert.equal(permissionClick({ closest: () => ({ dataset: { permOp: 'permissionAsk' } }) }), null);
});

test('the folder ask says why and that macOS asks next, before any prompt', async () => {
  const { folderAskHtml } = await import('../mac/onboarding/permissions.js');
  const h = folderAskHtml({ state: 'todo' });
  assert.match(h, /Find your repositories on this Mac/);
  assert.match(h, /macOS asks you first, once for each folder\. Choose Allow\./);
  assert.match(h, /changes nothing/);
  assert.match(h, /data-act="folders-allow">Look on this Mac</);
  assert.match(h, /data-act="folders-skip">Choose folders</);
  assert.match(folderAskHtml({ state: 'todo', asking: true }), /Waiting for your answer in the macOS window/);
  assert.doesNotMatch(folderAskHtml({ state: 'todo', asking: true }), /<button/);
  assert.match(folderAskHtml({ state: 'denied' }), /data-perm-op="permissionFix" data-perm-id="files"/);
  assert.equal(folderAskHtml({ state: 'ok' }), '');
});
