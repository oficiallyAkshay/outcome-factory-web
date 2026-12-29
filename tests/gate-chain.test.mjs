import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const yml = readFileSync(new URL('../.github/workflows/gate.yml', import.meta.url), 'utf8');
const jobBlocks = () => {
  const out = {};
  const part = yml.slice(yml.search(/^jobs:\s*$/m));
  for (const b of part.split(/^  (?=[\w-]+:\s*$)/m).slice(1)) out[b.match(/^([\w-]+):/)[1]] = b;
  return out;
};
const jobs = jobBlocks();
const needsOf = (b) => { const m = b.match(/^    needs: (.*)$/m); return m ? m[1].replace(/[\[\]\s]/g, '').split(',').filter(Boolean) : []; };
const depth = (n, seen = []) => { assert.ok(!seen.includes(n), 'no cycle'); return 1 + Math.max(0, ...needsOf(jobs[n]).map(d => depth(d, [...seen, n]))); };

test('the required gate check sits behind at most 2 serial jobs, so a pull request waits for runners at most twice', () => {
  assert.ok(jobs.gate, 'the job gate is there, the required check name');
  assert.ok(depth('gate') <= 2, `gate is job number ${depth('gate')} in its chain`);
  assert.equal((yml.match(/^  gate:/gm) || []).length, 1);
});

test('every tests/*.test.mjs file is run by a gate job, whole, with a limit for each test', () => {
  const runs = [...yml.matchAll(/^\s*node --test --test-timeout=\d+ ([^|\n]*)/gm)].map(m => m[1].replace(/ 2>&1/, '').replace(/^--test-concurrency=\S+ /, '').trim());
  assert.ok(runs.length >= 1);
  const files = readdirSync(new URL('../tests/', import.meta.url)).filter(f => f.endsWith('.test.mjs'));
  assert.ok(files.length > 100);
  assert.ok(runs.every(r => r === 'tests/*.test.mjs'), 'each run takes the whole glob, no shard or list that could drop a file');
  assert.equal(yml.match(/--test-shard/g), null);
  assert.doesNotMatch(yml, /--test-name-pattern|--test-skip|--exclude/);
});


test('every check step of the gate still runs, in the gate job', () => {
  const g = jobs.gate;
  for (const piece of [
    'node scripts/leak-scan.mjs', 'gitleaks" dir .', 'sha256sum -c', 'allowlist-agree.mjs', 'base/scripts/pr-kind.mjs',
    'base/scripts/new-controls.mjs', 'notes.json"', 'base/scripts/note-gate.mjs', 'front-end-check.mjs parts', 'scripts/mac-tested.sh',
    'path: engine', 'Note checks before tests',
  ]) assert.ok(g.includes(piece), `${piece} runs in gate`);
  assert.ok(g.indexOf('front-end-check.mjs parts') < g.indexOf('node --test'), 'the tests are the last step');
});

test('a push to main skips the tests only on a tested tree with no newer engine commit', () => {
  const g = jobs.gate;
  assert.match(g, /\^\{tree\}/);
  assert.match(g, /git -C engine log -1/);
  assert.match(g, /steps\.scope\.outputs\.skip != 'true'/);
});

test('an edited description does not rerun the tests, has its own group, and needs an earlier run that ran them', () => {
  assert.match(jobs.gate, /github\.event\.action == 'edited'\) && steps\.scope/);
  assert.match(yml, /format\('\{0\}-\{1\}', github\.ref, github\.event\.action == 'edited'\)/);
  assert.match(jobs.gate, /select\(\.name == "Tests" and \.conclusion == "success"\)/);
  assert.match(jobs.gate, /no passed run tested this head/);
});
