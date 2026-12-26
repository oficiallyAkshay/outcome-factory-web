import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config, measure, works, items, SWITCH_AT } from '../scripts/app-public/check.mjs';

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

const edir = mkdtempSync(join(tmpdir(), 'works-'));
const ev = o => { const f = join(edir, Math.random() + '.json'); writeFileSync(f, JSON.stringify({ items: o })); return f; };
const ok = { link: 'https://example.invalid/run/1', at: '2026-12-25T10:00:00Z' };

test('works counts the items of a group that have no evidence after the switch', () => {
  const all = items(root);
  assert.ok(all.workflows.includes('workflow:app') && all.workflows.length >= 6);
  assert.equal(works({ group: 'fork', evidence: ev({}) }), 1);
  assert.equal(works({ group: 'fork', evidence: ev({ 'fork:no-secret-no-deploy': ok }) }), 0);
  assert.equal(works({ group: 'fork', evidence: ev({ 'fork:no-secret-no-deploy': { ...ok, at: '2026-12-24T10:00:00Z' } }) }), 1, 'before the switch');
  assert.equal(works({ group: 'fork', evidence: ev({ 'fork:no-secret-no-deploy': { at: ok.at } }) }), 1, 'no link');
  assert.equal(works({ evidence: ev({}) }), all.workflows.length + all.jobs.length + 1 + all.install.length + 3);
  assert.equal(works({ group: 'install', evidence: ev({}) }), 3);
  assert.equal(works({ group: 'install', evidence: ev({ 'install:download': ok }) }), 2);
  const full = Object.fromEntries([...all.workflows, ...all.jobs, ...all.fork, ...all.install, ...all['old-app']].map(i => [i, ok]));
  assert.equal(works({ evidence: ev(full) }), 0);
});

test('works counts the old-app group', () => {
  assert.equal(works({ group: 'old-app', evidence: ev({}) }), 3);
  assert.equal(works({ group: 'old-app', evidence: ev({ 'old-app:page-update': ok, 'old-app:app-update': ok, 'old-app:redirect': ok }) }), 0);
  assert.equal(works({ group: 'old-app', evidence: ev({ 'old-app:page-update': ok }) }), 2);
});

test('works prints 999 when it cannot read, names an unknown group, or counts no planted item', () => {
  assert.equal(works({ evidence: join(edir, 'none.json') }), 999);
  assert.equal(works({ group: 'nope', evidence: ev({}) }), 999);
  assert.equal(works({ evidence: ev({ 'planted:missing-item': ok }) }), 999);
  assert.equal(works({ evidence: ev({}), tree: edir }), 999);
});

test('SWITCH_AT is a time', () => assert.ok(Number.isFinite(Date.parse(SWITCH_AT))));

test('the command line counts all groups when no group is named, and one group when it is', () => {
  const f = ev({});
  const run = (...a) => execFileSync('node', ['scripts/app-public/check.mjs', 'works', ...a, '--evidence', f], { cwd: root, encoding: 'utf8' });
  assert.equal(Number(run()), items(root).workflows.length + items(root).jobs.length + 1 + items(root).install.length + 3);
  assert.equal(run('fork'), '1\n');
});
