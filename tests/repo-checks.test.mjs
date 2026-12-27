// The two helpers of .github/workflows/repo-checks.yml: only a new security hole fails, and copies list the new ones first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holes, newHoles } from '../scripts/osv-new.mjs';
import { report } from '../scripts/clones-report.mjs';

const finding = (name, ...ids) => ({ results: [{ packages: [{ package: { ecosystem: 'npm', name, version: '1.0.0' }, vulnerabilities: ids.map(id => ({ id })) }] }] });

test('a hole already on the base is not new', () => {
  assert.deepEqual(newHoles(finding('a', 'X-1'), finding('a', 'X-1')), []);
});

test('a hole only the head holds is new', () => {
  assert.deepEqual(newHoles(finding('a', 'X-1'), finding('a', 'X-1', 'X-2')), ['npm:a@1.0.0 X-2']);
});

test('a report with no results holds no hole', () => {
  assert.equal(holes({}).size, 0);
  assert.deepEqual(newHoles({}, {}), []);
});

test('copies in a changed file come first', () => {
  const c = (a, b) => ({ firstFile: { name: a, start: 1 }, secondFile: { name: b, start: 2 }, lines: 9 });
  const out = report([c('old/a.js', 'old/b.js'), c('new/a.js', 'old/c.js')], ['new/a.js']);
  assert.ok(out.indexOf('new/a.js') < out.indexOf('old/a.js'));
  assert.match(out, /In files this pull request changes \(1\)/);
  assert.match(out, /Elsewhere \(1\)/);
});
