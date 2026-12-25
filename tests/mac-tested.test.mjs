import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tested = fileURLToPath(new URL('../scripts/mac-tested.sh', import.meta.url));
const scope = fileURLToPath(new URL('../scripts/mac-scope.sh', import.meta.url));

// A repository with main (a Mac file, a web file), and a pull request head that edits one file; `gh` is a fake that
// answers the three calls of mac-tested.sh from a table.
function setup({ prs = [1], passed = 1 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mac-tested-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=noreply@localhost', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' }).trim();
  const write = (path) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), `${Math.random()}\n`); };
  git('init', '-q', '-b', 'main');
  write('mac/core.swift'); write('web/card.js'); git('add', '.'); git('commit', '-qm', 'start');
  git('switch', '-q', '-c', 'pr');
  write('mac/core.swift'); git('add', '.'); git('commit', '-qm', 'pr');
  const head = git('rev-parse', 'HEAD');
  git('switch', '-q', 'main');
  const bin = mkdtempSync(join(tmpdir(), 'mac-tested-bin-'));
  writeFileSync(join(bin, 'gh'), `#!/bin/sh
case "$2" in
  */commits/*/pulls) printf '${prs.join('\\n')}\\n' ;;
  */pulls/*) echo ${head} ;;
  */runs?*) echo ${passed} ;;
esac
`);
  chmodSync(join(bin, 'gh'), 0o755);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, GH_TOKEN: 'x', GITHUB_REPOSITORY: 'o/r' };
  const run = (file, ...a) => execFileSync('sh', [file, ...a], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const done = () => { rmSync(dir, { recursive: true, force: true }); rmSync(bin, { recursive: true, force: true }); };
  return { done, git, write, head, run };
}

test('a merge whose Mac inputs equal the tested pull request head starts no Mac job; a different one does', () => {
  const { done, git, write, head, run } = setup();
  try {
    // squash merge: the same Mac file content as the pull request head
    git('checkout', head, '--', 'mac/core.swift'); write('docs/a.md'); git('add', '.'); git('commit', '-qm', 'squash');
    assert.equal(run(tested, 'HEAD'), `tested=${head}`);
    assert.equal(run(scope, `${head}..HEAD`), 'mac=false');
    // another Mac change landed on main before the squash: the combination was never tested
    git('reset', '-q', '--hard', 'HEAD~1');
    write('mac/other.swift'); git('add', '.'); git('commit', '-qm', 'other');
    git('checkout', head, '--', 'mac/core.swift'); git('add', '.'); git('commit', '-qm', 'squash2');
    assert.equal(run(tested, 'HEAD'), `tested=${head}`);
    assert.equal(run(scope, `${head}..HEAD`), 'mac=true');
    // the merge removed a web file the tested head still had
    git('rm', '-q', 'web/card.js'); git('commit', '-qm', 'remove');
    assert.equal(run(scope, `${head}..HEAD`), 'mac=true');
  } finally { done(); }
});

test('with no pull request, no passed mac run or an unreadable head it prints nothing, so the Mac job runs', () => {
  for (const opts of [{ prs: [] }, { passed: 0 }]) {
    const { done, run } = setup(opts);
    try { assert.equal(run(tested, 'HEAD'), ''); } finally { done(); }
  }
  const { done, git, head, run } = setup();
  try {
    git('branch', '-q', '-D', 'pr'); git('reflog', 'expire', '--expire=now', '--all'); git('gc', '-q', '--prune=now');
    assert.equal(run(tested, 'HEAD'), '');
    assert.equal(run(scope, `${head}..HEAD`), 'mac=true');
  } finally { done(); }
});
