import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/mac-scope.sh', import.meta.url));

test('the mac job runs for the app\'s build inputs, and when the change cannot be read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mac-scope-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=noreply@localhost', '-c', 'commit.gpgsign=false', ...a], { cwd: dir });
  const scope = (range) => execFileSync('sh', [script, range], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const write = (path) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), `${Math.random()}\n`); };
  const changed = (path) => { write(path); git('add', path); git('commit', '-qm', path); return scope('HEAD~1..HEAD'); };
  try {
    git('init', '-q');
    changed('start');
    for (const path of ['mac/core.swift', 'scripts/page-pack.mjs', 'web/page.json', '.github/workflows/mac.yml']) {
      assert.equal(changed(path), 'mac=true', path);
    }
    for (const path of ['web/card.js', 'web/app.css', 'docs/a.md', 'tests/a.test.mjs']) assert.equal(changed(path), 'mac=false', path);
    git('rm', '-q', 'web/app.css');
    git('commit', '-qm', 'remove');
    assert.equal(scope('HEAD~1..HEAD'), 'mac=true', 'a removed web file can break the copy');
    assert.equal(scope('nothing..HEAD'), 'mac=true');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
