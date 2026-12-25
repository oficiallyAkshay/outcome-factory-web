// Stacking has one scale: the --z-* tokens in app.css :root. No stylesheet writes a number, a calc or a fallback in z-index.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../web/', import.meta.url);
const sheets = readdirSync(dir).filter(f => f.endsWith('.css')).map(f => [f, readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]);

test('every z-index is a --z-* token that app.css defines; the number lives only in the token definition', () => {
  const app = sheets.find(([f]) => f === 'app.css')[1];
  const tokens = new Map([...app.matchAll(/(--z-[a-z]+):\s*(-?\d+)\s*[;}]/g)].map(m => [m[1], Number(m[2])]));
  assert.ok(tokens.size >= 8, 'the scale is defined');
  const bad = [];
  for (const [f, s] of sheets) for (const m of s.matchAll(/(?<![-\w])z-index\s*:\s*([^;}]*)/g)) {
    const v = m[1].trim().replace(/\s*!important$/, ''), t = /^var\((--z-[a-z]+)\)$/.exec(v);
    if (!t || !tokens.has(t[1])) bad.push(`${f}: z-index:${v}`);
  }
  assert.deepEqual(bad, []);
});

test('the scale is ordered: the dialog stacks above the wide ticket view, the panes and every tip', () => {
  const app = sheets.find(([f]) => f === 'app.css')[1];
  const z = n => Number(new RegExp(`--z-${n}:\\s*(-?\\d+)`).exec(app)[1]);
  for (const below of ['pane', 'menu', 'modal', 'pop', 'hover']) assert.ok(z('dialog') > z(below), `dialog above ${below}`);
  assert.ok(z('modal') > z('pane'), 'the wide ticket view is above a pane');
  assert.match(app, /\.scrim \{[^}]*z-index:var\(--z-dialog\)/, 'the keys dialog sits on the dialog layer');
  assert.match(app, /\.tmodal \{[^}]*z-index:var\(--z-modal\)/);
});
