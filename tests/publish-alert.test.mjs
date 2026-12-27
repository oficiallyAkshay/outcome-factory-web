// scripts/publish-alert.sh keeps one open issue while the front-end publish is red on main, and closes it when green.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const script = resolve('scripts/publish-alert.sh');

// A fake `gh`: `issue list` prints the open issue number in OPEN (none when empty); the failed run has one failed job, whose log is LOG;
// `run view` gives no log, as GitHub does while the run is open; every call is logged.
function run(result, open = '', which = [], logText = '') {
  const dir = mkdtempSync(join(tmpdir(), 'publish-alert-'));
  try {
    const log = join(dir, 'calls');
    writeFileSync(join(dir, 'gh'), `#!/bin/sh\necho "$*" >> "${log}"\n[ "$1 $2" = "issue list" ] && [ -n "$OPEN" ] && echo "$OPEN"\n[ "$1 $2" = "run view" ] && exit 1\n[ "$2" = "repos/o/r/actions/runs/1/jobs" ] && echo 5\n[ "$2" = "repos/o/r/actions/jobs/5/logs" ] && printf '%s' "$LOG"\nexit 0\n`);
    chmodSync(join(dir, 'gh'), 0o755);
    execFileSync('sh', [script, result, ...which], {
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REPO: 'o/r', RUN_URL: 'https://x/runs/1', RUN_ID: '1', OPEN: open, LOG: logText }, encoding: 'utf8',
    });
    return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('a failed publish opens one issue', () => {
  const calls = run('failure');
  assert.equal(calls.filter((c) => c.startsWith('issue create')).length, 1);
  assert.match(calls.join('\n'), /The front-end publish is failing on main[\s\S]*Run: https:\/\/x\/runs\/1/);
});

test('another failed publish adds no second issue', () => {
  const calls = run('failure', '7');
  assert.deepEqual(calls.filter((c) => !c.startsWith('issue list')), []);
});

test('a green publish closes the open issue', () => {
  const calls = run('success', '7');
  assert.ok(calls.some((c) => c.startsWith('issue close 7')), calls.join('\n'));
});

test('a green publish with no open issue does nothing', () => {
  assert.deepEqual(run('success').filter((c) => !c.startsWith('issue list')), []);
});

const STEP_LOG = '2026-12-23T08:19:11.1Z ::group::mac/test.sh\n2026-12-23T08:19:12.2Z the app\'s allowlist holds what the engine\'s does not: events.engine_fault.x\n2026-12-23T08:19:12.3Z ##[error]Process completed with exit code 1.\n';

test('a failed app release opens one issue that names the failing step\'s last error line', () => {
  const calls = run('failure', '', ['app'], STEP_LOG);
  assert.equal(calls.filter((c) => c.startsWith('issue create')).length, 1);
  const all = calls.join('\n');
  assert.match(all, /The app release is failing on main/);
  assert.match(all, /Reason: ##\[error\]Process completed with exit code 1\./);
});

test('the reason names the failed test and its error, not a passing test that has "failed" in its name', () => {
  const log = ['# Subtest: a failed publish opens one issue', 'ok 1 - a failed publish opens one issue', 'not ok 72 - tests/slow.test.mjs', '  ---', "  error: 'test timed out after 120000ms'", '  ...', '# fail 0', '##[error]Process completed with exit code 1.', '']
    .map(l => l && `2026-12-26T15:19:33.1234567Z ${l}`).join('\n');
  assert.match(run('failure', '', [], log).join('\n'), /Reason: tests\/slow\.test\.mjs: 'test timed out after 120000ms'\n/);
});

test('a line that says what broke is the reason before the bare exit line', () => {
  const log = '2026-12-26T15:19:33.1Z ##[error]PAGE_RELEASE_TOKEN is not set\n2026-12-26T15:19:33.2Z ##[error]Process completed with exit code 1.\n';
  assert.match(run('failure', '', [], log).join('\n'), /Reason: ##\[error\]PAGE_RELEASE_TOKEN is not set\n/);
});

test('a failed release whose log holds no error line says so', () => {
  assert.match(run('failure', '', ['app'], 'nothing here\n').join('\n'), /Reason: no error line was found/);
});

test('a green app release closes the app issue only', () => {
  assert.ok(run('success', '7', ['app']).some((c) => c.startsWith('issue close 7')));
  assert.match(run('success', '', ['app'])[0], /The app release is failing on main/);
});

test('the app and the page workflows both run the alert with their own name and read the run log', () => {
  const read = (f) => readFileSync(f, 'utf8');
  assert.match(read('.github/workflows/app.yml'), /alert:\n[\s\S]*actions: read[\s\S]*RUN_ID: \$\{\{ github\.run_id \}\}[\s\S]*publish-alert\.sh "\$RESULT" app/);
  assert.match(read('.github/workflows/page.yml'), /actions: read[\s\S]*RUN_ID: \$\{\{ github\.run_id \}\}[\s\S]*publish-alert\.sh "\$RESULT"/);
});

test('a failed record run opens the record issue', () => {
  const calls = run('failure', '', ['record']);
  assert.match(calls.join('\n'), /issue create[\s\S]*The merge record is failing on main/);
});
