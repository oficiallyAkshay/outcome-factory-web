// The public check refuses each kind of private thing, planted in a scratch repository, and the gate runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const home = ['/Users', 'jordan', 'work'].join('/');
const mail = ['jordan', 'corp.example'].join('@');
// A file at a path with its text (a string, or a Buffer for a picture).
function scan(files) {
  const dir = mkdtempSync(join(tmpdir(), 'kinds-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  for (const [p, c] of Object.entries(files)) { mkdirSync(join(dir, dirname(p)), { recursive: true }); writeFileSync(join(dir, p), c); git('add', p); }
  return spawnSync('node', [join(root, 'scripts/leak-scan.mjs')], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: dir, OF_LEAK_WORDS: '' } });
}
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const runner = r => `jobs:\n  a:\n    runs-on: ${r}\n    steps: []\n`;

const refused = {
  'a picture outside the kept folders': [{ 'docs/shot.png': png }, /docs\/shot\.png:1: picture or video/],
  'a video outside the kept folders': [{ 'notes/clip.mp4': png }, /notes\/clip\.mp4:1: picture or video/],
  'a home folder path': [{ 'a.md': `see ${home}\n` }, /a\.md:1: home folder path/],
  'a Linux home folder path': [{ 'a.md': `see ${['/home', 'jordan', 'x'].join('/')}\n` }, /home folder path/],
  'an email address': [{ 'a.md': `ask ${mail}\n` }, /a\.md:1/],
  'a self-hosted runner': [{ '.github/workflows/a.yml': runner('self-hosted') }, /a\.yml:3: runner/],
  'a runner list': [{ '.github/workflows/a.yml': runner('[ubuntu-latest]') }, /a\.yml:3: runner/],
  'an older runner': [{ '.github/workflows/a.yml': runner('ubuntu-22.04') }, /a\.yml:3: runner/],
  'a runner set by an expression': [{ '.github/workflows/a.yml': runner('${{ matrix.os }}') }, /a\.yml:3: runner/],
  'a runner on its own line': [{ '.github/workflows/a.yml': 'jobs:\n  a:\n    runs-on:\n      - macos-14\n' }, /a\.yml:3: runner/],
  'a runner in an action folder': [{ '.github/actions/x/action.yml': runner('windows-latest') }, /action\.yml:3: runner/],
};
for (const [name, [files, re]] of Object.entries(refused)) {
  test(`the public check exits 1 on ${name}`, () => {
    const r = scan(files);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, re);
  });
}

test('the public check passes kept pictures, made-up paths and the two runners', () => {
  const r = scan({
    'web/art/a.png': png, 'mac/b.jpg': png, '.github/notes/c.svg': '<svg/>',
    'a.md': ['path', '/Us' + 'ers/sample/code', 'and', '/ho' + 'me/runner/work\n'].join(' '),
    '.github/workflows/a.yml': runner('ubuntu-latest'), '.github/workflows/b.yml': runner('"macos-latest"'),
  });
  assert.equal(r.status, 0, r.stderr);
});

test('the gate runs the public check, then gitleaks checked against its checksum', () => {
  const gate = readFileSync(join(root, '.github/workflows/gate.yml'), 'utf8');
  assert.ok(gate.indexOf('node scripts/leak-scan.mjs') > 0 && gate.indexOf('gitleaks" dir .') > gate.indexOf('leak-scan.mjs'));
  assert.match(gate, /sha256sum -c/);
  assert.match(gate, /runs-on: ubuntu-latest/);
  assert.match(readFileSync(join(root, '.github/gitleaks.toml'), 'utf8'), /useDefault = true/);
});
