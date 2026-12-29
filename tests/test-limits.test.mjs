// A check that never ends costs hours and names nothing: every job has a time limit, `node --test` runs with a per-test limit,
// a test that hangs fails with its name, and a failing step leaves the globals it patched as it found them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshotGlobals } from './helpers/globals.mjs';

const dir = new URL('../.github/workflows/', import.meta.url);
const files = readdirSync(dir).filter(f => /\.ya?ml$/.test(f));

// A job is a two-space key under `jobs:`; its block runs to the next one. Each must hold `timeout-minutes: <1..60>` at job level.
function jobs(text) {
  const lines = text.split('\n'), i = lines.findIndex(l => l === 'jobs:');
  const out = []; let cur = null;
  for (const l of lines.slice(i + 1)) {
    const m = l.match(/^  ([\w-]+):\s*$/);
    if (m) { cur = { name: m[1], body: [] }; out.push(cur); } else if (cur) cur.body.push(l);
  }
  return out;
}

test('every job of every workflow has a time limit', () => {
  let n = 0;
  for (const f of files) for (const j of jobs(readFileSync(new URL(f, dir), 'utf8'))) {
    n++;
    const m = j.body.join('\n').match(/^    timeout-minutes: (\d+)\s*$/m);
    assert.ok(m && +m[1] >= 1 && +m[1] <= 60, `${f} job ${j.name} needs timeout-minutes of 1 to 60`);
  }
  assert.ok(n >= 8, `read the jobs (${n})`);
  assert.match(readFileSync(new URL('gate.yml', dir), 'utf8'), /^  gate:\n    runs-on: .*\n    timeout-minutes: 20$/m);
});

test('the suite runs with a limit for each test', () => {
  for (const f of ['gate.yml', 'page.yml']) assert.match(readFileSync(new URL(f, dir), 'utf8'), /node --test --test-timeout=\d+ (--test-shard="\$SHARD\/4" |--test-concurrency="\$\(nproc\)" )?tests\/\*\.test\.mjs/, f);
});

// The runner's limit also ends a whole file, so a longer limit set in a test never applies: a slow runner then fails a test that was still working.
test('no test sets itself a longer limit than the suite gives its file', () => {
  const suite = Math.min(...['gate.yml', 'page.yml'].map(f => +readFileSync(new URL(f, dir), 'utf8').match(/--test-timeout=(\d+)/)[1]));
  const tests = new URL('./', import.meta.url);
  for (const f of readdirSync(tests).filter(f => f.endsWith('.test.mjs') && f !== 'test-limits.test.mjs'))
    for (const m of readFileSync(new URL(f, tests), 'utf8').matchAll(/^test\(.*\btimeout: (\d+)/gm)) assert.ok(+m[1] <= suite, `${f} sets ${m[1]} ms, the suite ends its file at ${suite} ms`);
});

test('a test that never ends fails within its limit and its file is named in the log', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'hang-'));
  try {
    const f = join(tmp, 'hang.test.mjs');
    writeFileSync(f, "import test from 'node:test';\ntest('the hanging step', () => new Promise(() => setInterval(() => {}, 1000)));\n");
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
    const t0 = Date.now();
    const r = spawnSync(process.execPath, ['--test', '--test-timeout=1500', f], { encoding: 'utf8', timeout: 30000, env });
    assert.notEqual(r.status, 0, 'the run fails');
    assert.ok(Date.now() - t0 < 20000, 'and ends within its limit');
    assert.match(r.stdout + r.stderr, /hang\.test\.mjs[\s\S]*timed out after 1500ms/, 'naming the file that hangs');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('a failing step leaves the patched globals as they were', () => {
  const before = { fetch: globalThis.fetch, st: globalThis.setTimeout, err: console.error, hadHistory: 'history' in globalThis };
  const restore = snapshotGlobals();
  try {
    Object.assign(globalThis, { fetch: () => 1, history: {}, setTimeout: () => 0 }); console.error = () => {};
    throw new Error('a step failed');
  } catch { /* the step failed */ } finally { restore(); }
  assert.equal(globalThis.fetch, before.fetch);
  assert.equal(globalThis.setTimeout, before.st);
  assert.equal(console.error, before.err);
  assert.equal('history' in globalThis, before.hadHistory);
});
