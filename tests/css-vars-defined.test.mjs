// Every var(--x) a page stylesheet uses is defined: a :root token, or a custom property some rule sets. An undefined one computes to nothing (a mask of none, a solid wedge).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = new URL('../web/', import.meta.url);
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const jsFiles = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? jsFiles(join(d, e.name)) : e.name.endsWith('.js') ? [join(d, e.name)] : []);
// Custom properties the scripts set inline (style="--d:3", style.setProperty('--k', ..)) count as defined.
const jsText = jsFiles(fileURLToPath(dir)).map(f => readFileSync(f, 'utf8')).join('\n');
const files = readdirSync(dir).filter(f => f.endsWith('.css'));
const css = Object.fromEntries(files.map(f => [f, strip(readFileSync(new URL(f, dir), 'utf8'))]));
const defined = text => new Set([...text.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)].map(m => m[1]));
// A var with a fallback, var(--x, y), is safe by itself.
const undefinedUses = (sheets, defs) => {
  const bad = [];
  for (const [f, s] of Object.entries(sheets)) for (const m of s.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) if (!defs.has(m[1])) bad.push(`${f} ${m[1]}`);
  return [...new Set(bad)];
};

test('every var(--x) in the page stylesheets has a definition', () => {
  assert.ok(files.length >= 9, 'the page sheets are read');
  assert.deepEqual(undefinedUses(css, new Set([...defined(Object.values(css).join('\n')), ...[...jsText.matchAll(/(--[\w-]+)\s*[:'"]/g)].map(m => m[1])])), []);
});

test('the check sees an undefined var: a planted one is caught', () => {
  assert.deepEqual(undefinedUses({ 'x.css': '.a { mask:var(--nope) }' }, defined(':root { --yes:1 }')), ['x.css --nope']);
});

test('--black, --white and --w-reg are defined in :root of app.css', () => {
  for (const t of ['--black', '--white', '--w-reg']) assert.match(css['app.css'], new RegExp(`${t}:`));
});
