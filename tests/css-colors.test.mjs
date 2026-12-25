// Every colour has one home: the :root token definitions. No page stylesheet writes a hex, rgb or hsl literal anywhere else.
// Allowed outside :root: var(--token), transparent, currentColor and color-mix() of tokens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../web/', import.meta.url);
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const outsideRoot = s => { // drop every `:root { ... }` block, brace-matched
  let out = '', i = 0;
  for (;;) {
    const k = s.indexOf(':root', i);
    if (k < 0) return out + s.slice(i);
    out += s.slice(i, k);
    let d = 0, j = s.indexOf('{', k);
    for (; j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) break; }
    i = j + 1;
  }
};
const sheets = readdirSync(dir).filter(f => f.endsWith('.css')).map(f => [f, outsideRoot(strip(readFileSync(new URL(f, dir), 'utf8')))]);
const LIT = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/g;

test('no hex, rgb or hsl literal sits outside :root in any page stylesheet', () => {
  assert.ok(sheets.length >= 9, 'the page sheets are read');
  const bad = [];
  for (const [f, s] of sheets) s.split('\n').forEach((line, n) => { for (const m of line.matchAll(LIT)) bad.push(`${f}:${n + 1} ${m[0]}`); });
  assert.deepEqual(bad, []);
});

test('the check sees a literal: a stray colour in a rule is caught, one in :root is not', () => {
  assert.equal([...outsideRoot(':root { --a:#fff }\n.x { color:#abc }').matchAll(LIT)].length, 1);
  assert.equal([...outsideRoot(':root { --a:rgba(0,0,0,.5) }\n.x { color:var(--a); background:color-mix(in srgb, var(--a) 5%, transparent) }').matchAll(LIT)].length, 0);
});

test('the Home sentence under the title uses the text colour with a soft shade, so it reads on the gradient', () => {
  const home = strip(readFileSync(new URL('home.css', dir), 'utf8'));
  const rule = home.match(/\.hsub\s*\{([^}]*)\}/)[1];
  assert.match(rule, /(?:^|;)\s*color:\s*var\(--text\)/, '.hsub uses --text, not a faint grey');
  assert.match(rule, /text-shadow:[^;]*var\(--shade-\d+\)/, '.hsub has a soft shade behind it');
});
