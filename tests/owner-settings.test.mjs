import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, ownerSettings, loadSettings, settings } from '../web/model/owner-settings.js';

const root = fileURLToPath(new URL('..', import.meta.url));

test('with no file, an empty file or odd values, every setting is its neutral default', async () => {
  for (const raw of [null, undefined, [], 'x', {}, { whatsNewSite: '' }, { whatsNewSite: 'http://plain.example' }, { whatsNewSite: 'not a url' }, { whatsNewSite: 5 }])
    assert.deepEqual(ownerSettings(raw), DEFAULTS);
  assert.deepEqual(await loadSettings(async () => { throw new Error('no file'); }), DEFAULTS);
  assert.deepEqual(await loadSettings(async () => ({ ok: false })), DEFAULTS);
  assert.deepEqual(await loadSettings(async () => ({ ok: true, json: async () => { throw new Error('bad json'); } })), DEFAULTS);
});

test('a copy supplies its own https value through the file, with no code change', async () => {
  const got = await loadSettings(async () => ({ ok: true, json: async () => ({ whatsNewSite: 'https://notes.example/a.html', extra: 1 }) }));
  assert.equal(got.whatsNewSite, 'https://notes.example/a.html');
  assert.deepEqual(Object.keys(got), Object.keys(DEFAULTS));
  assert.equal(settings(), got);
  await loadSettings(async () => ({ ok: false }));
});

test('the shipped web/settings.json is neutral', () => {
  assert.deepEqual(ownerSettings(JSON.parse(readFileSync(join(root, 'web/settings.json'), 'utf8'))), DEFAULTS);
});

test('no page, app or workflow file names the owner account', t => {
  // The forbidden values come from the environment, never from this file.
  const forbidden = (process.env.OWNER_FORBIDDEN_VALUES || '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
  if (!forbidden.length) return t.skip('OWNER_FORBIDDEN_VALUES is not set');
  const hits = [];
  const walk = d => { for (const f of readdirSync(d)) { if (f === 'vendor' || f === 'node_modules') continue; const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|json|html|swift|sh|mjs|css|yml)$/.test(f) && (txt => forbidden.some(v => txt.includes(v)))(readFileSync(p, 'utf8').toLowerCase())) hits.push(p); } };
  for (const d of ['web', 'mac', '.github']) walk(join(root, d));
  assert.deepEqual(hits, []);
});

test('the owner name and account come from the file and default to empty', async () => {
  assert.equal(DEFAULTS['owner.name'], '');
  assert.equal(DEFAULTS['owner.account'], '');
  const got = ownerSettings({ 'owner.name': ' Sample Person ', 'owner.account': 'sample-account', 'owner.other': 'x' });
  assert.equal(got['owner.name'], 'Sample Person');
  assert.equal(got['owner.account'], 'sample-account');
  assert.equal(ownerSettings({ 'owner.name': 5 })['owner.name'], '');
});

test('no file holds a dated owner remark or a real board ticket id', () => {
  const day = '\\b\\d{4}-\\d{2}-\\d{2}\\b';
  const remark = new RegExp(`\\bowner(?:'s)?\\b[^\\n]{0,40}${day}|${day}[^\\n]{0,20}\\bowner\\b|\\(owner[,:]|\\bowner rulings?\\b`, 'i');
  const ticket = /\b(?:OSS|AST|NIR|ENS)-\d{3,}\b/;
  const hits = [];
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(f => f && !f.startsWith('vendor/') && !f.includes('/vendor/') && /\.(js|mjs|json|html|swift|sh|css|yml|md|svg)$/.test(f) && existsSync(join(root, f)));
  for (const f of files) readFileSync(join(root, f), 'utf8').split('\n').forEach((l, i) => { if (remark.test(l) || ticket.test(l)) hits.push(`${f}:${i + 1}`); });
  assert.deepEqual(hits, []);
});
