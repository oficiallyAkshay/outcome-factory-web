import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { probe } from '../scripts/app-public/setup-probe.mjs';

const dir = mkdtempSync(join(tmpdir(), 'probe-'));
const state = (o) => { const f = join(dir, Math.random() + '.json'); writeFileSync(f, JSON.stringify(o)); return f; };
const repo = 'sample-owner/sample-app';

test('a first screen shown after the switch is recorded as install evidence', () => {
  const ev = join(dir, 'evidence.json');
  assert.equal(probe({ file: state({ step: 'welcome', at: '2026-12-26T10:00:00Z' }), repo, evidence: ev, now: Date.parse('2026-12-27T00:00:00Z') }), 1);
  const item = JSON.parse(readFileSync(ev, 'utf8')).items['install:first-screen'];
  assert.equal(item.link, `https://github.com/${repo}/releases/latest`);
  assert.equal(item.at, '2026-12-26T10:00:00Z');
});

test('it records nothing for a missing, old, unknown or malformed state', () => {
  const ev = join(dir, 'none.json');
  const now = Date.parse('2026-12-27T00:00:00Z');
  assert.equal(probe({ file: join(dir, 'absent.json'), repo, evidence: ev, now }), 0);
  assert.equal(probe({ file: state({ step: 'welcome', at: '2026-12-24T10:00:00Z' }), repo, evidence: ev, now }), 0);
  assert.equal(probe({ file: state({ step: 'other', at: '2026-12-26T10:00:00Z' }), repo, evidence: ev, now }), 0);
  assert.equal(probe({ file: state({ step: 'connect', at: 'x' }), repo, evidence: ev, now }), 0);
  assert.equal(probe({ file: state({ step: 'connect', at: '2026-12-26T10:00:00Z' }), repo: 'bad', evidence: ev, now }), 0);
  assert.equal(existsSync(ev), false);
});

test('the app writes the state file when the first screen shows', () => {
  const src = readFileSync(new URL('../mac/onboarding.swift', import.meta.url), 'utf8');
  assert.match(src, /first-setup-screen\.json/);
  assert.match(src, /noteFirstScreen\(step\)/);
});

test('cleanup', () => rmSync(dir, { recursive: true, force: true }));
