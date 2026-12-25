import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config, measure } from '../scripts/app-public/check.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'saved-'));
const save = (o, at = new Date().toISOString()) => { const f = join(dir, Math.random() + '.json'); writeFileSync(f, JSON.stringify({ at, ownerSettings: o })); return f; };

test('a clean tree with the owner value in the config repository counts 0', async () => {
  assert.equal(await measure(root, { whatsNewSite: 'https://owner.example/notes.html' }), 0);
  assert.equal(await config({ saved: save({ whatsNewSite: 'https://owner.example/notes.html' }) }), 0);
});

test('an owner value the build drops is counted as missing', async () => {
  assert.equal(await measure(root, { whatsNewSite: 'http://not-https.example' }), 1);
  assert.equal(await measure(root, { unknownKey: 'zq-unseen-value' }), 1);
});

test('it prints 999 when it cannot read, when the saved result is old, or is malformed', async () => {
  assert.equal(await config({ saved: join(dir, 'missing.json') }), 999);
  assert.equal(await config({ saved: save({ whatsNewSite: '' }, new Date(Date.now() - 61 * 60000).toISOString()) }), 999);
  assert.equal(await config({ saved: save({}, 'not a date') }), 999);
  assert.equal(await config({ saved: save({ whatsNewSite: '' }), tree: join(dir, 'no-tree') }), 999);
});

test('the command prints one number and nothing else', () => {
  const out = execFileSync('node', ['scripts/app-public/check.mjs', 'config', '--saved', save({ whatsNewSite: 'https://owner.example/a.html' })], { cwd: root, encoding: 'utf8' });
  assert.equal(out, '0\n');
  assert.equal(execFileSync('node', ['scripts/app-public/check.mjs', 'nope'], { cwd: root, encoding: 'utf8' }), '999\n');
});

test('the planted owner value in the defaults is counted, so the check can fail', async () => {
  // measure() on a tree whose defaults hold the owner value counts it; config() runs this plant itself and trusts it only when it is caught.
  assert.equal(await config({ saved: save({ whatsNewSite: 'https://owner.example/notes.html' }) }) !== 999, true);
});


test('the owner name and account in the config repository count 0 and never show in the app', async () => {
  const owner = { 'owner.name': 'Zq Sample Person', 'owner.account': 'zq-sample-account' };
  assert.equal(await measure(root, owner), 0);
  assert.equal(await config({ saved: save(owner) }), 0);
});

test('cleanup', () => rmSync(dir, { recursive: true, force: true }));
