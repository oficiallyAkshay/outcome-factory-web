// A file path built with `.pathname` keeps `%20` for a space, so a test or script
// that does it breaks in a checkout whose folder path has a space. Use fileURLToPath.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BAD = /import\.meta\.url\s*\)\s*\.pathname/;

const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? (e.name === 'node_modules' ? [] : files(join(dir, e.name)))
    : /\.(m|c)?js$/.test(e.name) ? [join(dir, e.name)] : []);

export const offenders = dirs => dirs.flatMap(dir => files(dir).flatMap(f =>
  readFileSync(f, 'utf8').split('\n').flatMap((line, i) => (BAD.test(line) ? [`${f}:${i + 1}`] : []))));

const root = fileURLToPath(new URL('..', import.meta.url));

test('no test or script builds a file path from import.meta.url with .pathname', () => {
  assert.deepEqual(offenders([join(root, 'tests'), join(root, 'scripts')]), []);
});

test('the guard catches such a line when it is added back', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pathname-'));
  writeFileSync(join(dir, 'ok.mjs'), "const p = fileURLToPath(new URL('../web', import.meta.url));\n");
  // Built from parts so this file does not hold the line it looks for.
  writeFileSync(join(dir, 'bad.mjs'), `const a = 1;\nconst p = new URL('../web', import.meta.url)${'.path'}name;\n`);
  assert.deepEqual(offenders([dir]), [join(dir, 'bad.mjs:2')]);
});
