import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pack, pageInfo, stampOf, nextPatch, newKeyPair } from '../scripts/page-pack.mjs';

test('a later commit gives a bigger build', () => {
  assert.equal(stampOf(0), '19700101000000');
  assert.ok(Number(stampOf(1_800_000_001)) > Number(stampOf(1_800_000_000)));
});

test('minEngineApi must be a release number', () => {
  assert.throws(() => pageInfo(0, '{}'));
  assert.equal(pageInfo(0, '{"minEngineApi":"1.2.3"}').minEngineApi, '1.2.3');
});

test('the front end carries a release number people see, and its commit time only as the build', () => {
  const info = pageInfo(1_800_000_000, '{"minEngineApi":"0.2.0"}', 'v0.4.3');
  assert.equal(info.version, '0.4.3');
  assert.equal(info.build, stampOf(1_800_000_000));
  assert.doesNotMatch(info.version, /^\d{8,}$/, 'the version is no date stamp');
  assert.equal(pageInfo(0, '{"minEngineApi":"0.2.0"}', '').version, undefined, 'no release number: none is made up');
  assert.throws(() => pageInfo(0, '{"minEngineApi":"0.2.0"}', '20261212045519'), /release number/);
  assert.equal(nextPatch('v0.4.2'), '0.4.3');
  assert.equal(nextPatch('0.9.9'), '0.9.10');
  assert.throws(() => nextPatch(''), /not a release number/);
});

test('the archive holds index.html at its top, and page.json matches it', () => {
  const out = mkdtempSync(join(tmpdir(), 'pp-'));
  try {
    const r = pack(out, 1_800_000_000);
    const meta = JSON.parse(readFileSync(join(out, 'page.json'), 'utf8'));
    assert.equal(meta.build, r.build);
    assert.ok(r.archive.endsWith(`page-${r.build}.tar.gz`), 'the archive is named by its build');
    assert.equal(meta.sha256, createHash('sha256').update(readFileSync(r.archive)).digest('hex'));
    const names = execFileSync('tar', ['-tzf', r.archive], { encoding: 'utf8' }).split('\n');
    assert.ok(names.includes('./index.html') && names.includes('./page.json'));
    assert.equal(JSON.parse(execFileSync('tar', ['-xzOf', r.archive, './page.json'], { encoding: 'utf8' })).build, r.build);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('with a signing key, page.json carries a signature over the build and the checksum that the public key verifies', () => {
  const out = mkdtempSync(join(tmpdir(), 'pp-'));
  try {
    const { publicKey, privateKey } = newKeyPair();
    const r = pack(out, 1_800_000_000, privateKey);
    const meta = JSON.parse(readFileSync(join(out, 'page.json'), 'utf8'));
    const spki = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(publicKey, 'base64')]);
    const pub = createPublicKey({ key: spki, format: 'der', type: 'spki' });
    assert.equal(Buffer.from(publicKey, 'base64').length, 32, 'the app reads a raw 32 byte key');
    assert.ok(verify(null, Buffer.from(`page-${r.build}:${meta.sha256}`), pub, Buffer.from(meta.signature, 'base64')));
    assert.ok(!verify(null, Buffer.from(`page-${r.build}:${'0'.repeat(64)}`), pub, Buffer.from(meta.signature, 'base64')), 'another checksum does not verify');
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('without a signing key, page.json carries no signature', () => {
  const out = mkdtempSync(join(tmpdir(), 'pp-'));
  try {
    pack(out, 1_800_000_000, '');
    assert.equal(JSON.parse(readFileSync(join(out, 'page.json'), 'utf8')).signature, undefined);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
