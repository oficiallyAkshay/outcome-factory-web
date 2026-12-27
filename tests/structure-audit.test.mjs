// The structure audit gives each source file a result for four topics, and `audit` prints one number: never 0 when it could not read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { auditRepo, hasReason, audit, plantsCaught, count, definitions, isSource, table, TOPICS, FAIL, LIMITS } from '../scripts/structure-audit.mjs';

const made = (over = {}) => {
  const res = audit({ 'web/a.js': 'export const used = 1\n', 'web/b.js': 'import { used } from "./a.js"\nexport const lonely = used\n' });
  return JSON.stringify({ at: Date.now(), count: res.findings.length, files: res.files, findings: res.findings, ...over });
};

test('every file has a result for each of the four topics', () => {
  const res = audit({ 'web/a.js': 'export const x = 1\n' });
  assert.deepEqual(TOPICS, ['structure', 'dead', 'copies', 'oversized']);
  for (const t of TOPICS) assert.ok(Array.isArray(res.files['web/a.js'][t]), t);
});

test('an unused export is dead, a used one is not, and a file over its limit is oversized', () => {
  const res = audit({ 'web/a.js': 'export const used = 1\nexport const nobody = 2\n', 'web/big.js': 'const a = 1\n'.repeat(LIMITS.js + 1) }, { 'web/u.js': 'import { used } from "./a.js"' });
  assert.deepEqual(res.files['web/a.js'].dead, ['nobody']);
  assert.equal(res.files['web/big.js'].oversized.length, 1);
});

test('a CSS class built at run time is not dead, one nothing names is', () => {
  const res = audit({ 'web/x.css': '.p2-asking { color: red }\n.orphan { color: red }\n', 'web/x.js': 'el.className = `p2-${state}`' });
  assert.deepEqual(res.files['web/x.css'].dead, ['orphan']);
});

test('a copied run of lines is found in both files', () => {
  const run = Array.from({ length: 8 }, (_, i) => `const copiedLine${i} = compute(argument${i}, another${i}); // copy`).join('\n');
  const res = audit({ 'web/a.js': run, 'web/b.js': run });
  assert.equal(res.files['web/a.js'].copies.length, 1);
  assert.equal(res.files['web/b.js'].copies.length, 1);
});

test('definitions reads JS exports, CSS classes and Swift types', () => {
  assert.deepEqual(definitions('a.js', 'export function f() {}\nexport const g = 1\nexport { h as i }'), ['f', 'g', 'i']);
  assert.deepEqual(definitions('a.css', '.one .two:hover { }'), ['one', 'two']);
  assert.deepEqual(definitions('a.swift', 'final class Box {}\nprivate func go() {}'), ['Box', 'go']);
});

test('only page and Mac app sources count, never vendored code', () => {
  assert.ok(isSource('web/app.js') && isSource('mac/core.swift'));
  assert.ok(!isSource('web/vendor/chat/chat.js') && !isSource('scripts/x.mjs') && !isSource('web/art/a.png'));
});

test('the planted bad cases are caught, and a blind audit is not', () => {
  assert.equal(plantsCaught(), true);
  assert.equal(plantsCaught(() => ({ files: {}, findings: [] })), false);
});

test('count prints the findings of a fresh result', () => assert.equal(count(made()), JSON.parse(made()).findings.length));

test('count prints 999, never 0, when it cannot read, the result is old, a topic is missing or a plant is missed', () => {
  const now = Date.now();
  for (const text of ['', 'not json', '{}', made({ at: now - 2 * 36e5 }), made({ at: now + 36e5 }), made({ count: 0 }), made({ files: {} }), made({ findings: [] })])
    assert.equal(count(text), FAIL, text.slice(0, 40));
  const r = JSON.parse(made()); delete r.files['web/a.js'].copies;
  assert.equal(count(JSON.stringify(r)), FAIL);
  assert.equal(count(made(), { plants: () => false }), FAIL);
});

test('the table lists every file', () => assert.match(table(audit({ 'web/a.js': 'export const x = 1\n' })), /\| web\/a\.js \| 1 \|/));

test('front-end-check audit prints one number and nothing else', () => {
  const dir = mkdtempSync(join(tmpdir(), 'audit-'));
  try {
    writeFileSync(join(dir, 'r.json'), made());
    const run = f => execFileSync(process.execPath, ['scripts/front-end-check.mjs', 'audit', f], { encoding: 'utf8' });
    assert.match(run(join(dir, 'r.json')), /^\d+\n$/);
    assert.equal(run(join(dir, 'missing.json')), '999\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('front-end-check audit with no saved result records one itself', () => {
  const dir = mkdtempSync(join(tmpdir(), 'audit-home-'));
  try {
    const out = execFileSync(process.execPath, ['scripts/front-end-check.mjs', 'audit'], { encoding: 'utf8', env: { ...process.env, OF_HOME: dir } });
    assert.match(out, /^\d+\n$/);
    assert.notEqual(out, '999\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a listed refusal with a reason settles its finding, and one with no reason does not', () => {
  const files = { 'web/big.js': '// a comment line\n'.repeat(LIMITS.js + 1) };
  const why = 'one screen whose parts share state and are pinned by its tests';
  const settled = audit(files, {}, [{ file: 'web/big.js', topic: 'oversized', reason: why }]);
  assert.equal(settled.findings.length, 0);
  assert.equal(settled.files['web/big.js'].refused.oversized, why);
  for (const reason of [undefined, '', '   ', 'too big']) assert.equal(audit(files, {}, [{ file: 'web/big.js', topic: 'oversized', reason }]).findings.length, 1, String(reason));
  assert.equal(audit(files, {}, [{ file: 'web/big.js', topic: 'dead', reason: why }]).findings.length, 1, 'another topic is not settled');
  const text = JSON.stringify({ at: Date.now(), count: 0, files: settled.files, findings: settled.findings });
  assert.equal(count(text), 0);
});

test('the repository lists only refusals with a reason that still name a real finding, and the audit reads 0', () => {
  const list = JSON.parse(readFileSync(new URL('../docs/audit/refusals.json', import.meta.url), 'utf8'));
  assert.ok(list.length > 0);
  for (const x of list) assert.ok(hasReason(x), `${x.file} ${x.topic} has no reason`);
  const files = Object.fromEntries(Object.keys(auditRepo().files).map(p => [p, readFileSync(new URL('../' + p, import.meta.url), 'utf8')]));
  const real = new Set(audit(files).findings.map(f => `${f.file}|${f.topic}`));
  for (const x of list) assert.ok(real.has(`${x.file}|${x.topic}`), `${x.file} ${x.topic} is listed but is no finding any more`);
  assert.equal(auditRepo().findings.length, 0);
});
