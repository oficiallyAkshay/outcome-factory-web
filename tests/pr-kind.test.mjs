// Each pull request says its kind, feature or fix, and the gate check fails one that names none or both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { kindOf } from '../scripts/pr-kind.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the kind is one line of the description; none, both, or a word inside a sentence is no kind', () => {
  assert.equal(kindOf('Closes T-1\n\nBuilt by Outcome Factory.\n\nKind: feature'), 'feature', 'the body the engine opens');
  assert.equal(kindOf('kind:  Fix \r\nmore'), 'fix');
  assert.equal(kindOf('Kind: feature\nKind: fix'), null, 'both is no kind');
  assert.equal(kindOf('This kind: fix of things'), null);
  assert.equal(kindOf(null), null);
});

test('the template holds both kind lines with what each means, so it names no kind until one is kept', () => {
  const t = read('.github/pull_request_template.md');
  assert.match(t, /^Kind: feature$/m);
  assert.match(t, /^Kind: fix$/m);
  assert.match(t, /feature: it gives an app user or a developer more power/);
  assert.match(t, /fix: a fix or internal work/);
  assert.equal(kindOf(t), null);
});

test('the gate check script fails a pull request with no kind or both, and passes one with a kind', () => {
  const run = body => { try { return { code: 0, out: execFileSync('node', ['scripts/pr-kind.mjs'], { cwd: new URL('..', import.meta.url), env: { ...process.env, PR_BODY: body }, encoding: 'utf8', stdio: 'pipe' }) }; } catch (e) { return { code: e.status, out: String(e.stderr) }; } };
  const none = run('Closes T-1');
  assert.equal(none.code, 1);
  assert.match(none.out, /names no kind/);
  assert.equal(run('Kind: feature\nKind: fix').code, 1);
  assert.deepEqual(run('Kind: fix'), { code: 0, out: 'kind: fix\n' });
});

test('gate.yml runs the base\'s kind check on each pull request, again on an edited description', () => {
  const gate = read('.github/workflows/gate.yml');
  assert.match(gate, /types: \[opened, synchronize, reopened, edited\]/);
  assert.match(gate, /ref: '\$\{\{ github\.event\.pull_request\.base\.sha \}\}', path: base/, 'the check comes from the base, never from the pull request it judges');
  assert.match(gate, /then node base\/scripts\/pr-kind\.mjs;[^\n]*\n\s+env:\n\s+PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}/);
});

test('main requires mac, so no edited description ever posts a mac check: only the real run does', () => {
  const gate = read('.github/workflows/gate.yml');
  const mac = read('.github/workflows/mac.yml');
  assert.doesNotMatch(gate, /^  mac:/m, 'a skipped mac job in gate.yml would pass the required check while the real one runs');
  assert.match(mac, /^  mac:\n/m);
  assert.match(mac, /types: \[opened, synchronize, reopened\]\n/);
  assert.doesNotMatch(mac, /, edited/);
  // Its one condition skips the job when the app's inputs did not change, and runs it when the scope job cannot tell.
  assert.deepEqual(mac.match(/^\s+if:.*$/gm), ["    if: ${{ !cancelled() && needs.scope.outputs.mac != 'false' }}"]);
  assert.match(mac, /\.\/mac\/test\.sh[\s\S]*\.\/mac\/build\.sh/);
});
