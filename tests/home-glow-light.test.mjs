// The Home backdrop must not hold blurred surfaces: a `filter:blur` on a glow that moves and fades for hours makes the web process
// keep a large blurred surface for each glow (hundreds of MB on a retina window, outside the page's script heap that the other window
// memory tests measure). The glows are radial gradients, and no endless animation anywhere in the page's styles uses a blur filter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../web/', import.meta.url);
const css = f => readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('the Home glows draw with gradients, not a blur filter', () => {
  const home = css('home.css');
  const rules = [...home.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => /\.hglow/.test(m[1]));
  assert.ok(rules.length >= 5, 'the glow rules are found');
  for (const [, sel, body] of rules) assert.doesNotMatch(body, /\bfilter\s*:|backdrop-filter/, `${sel.trim()} has a filter`);
  assert.match(home, /\.hglow::before[^}]*radial-gradient/);
});

test('no rule with an endless animation also blurs', () => {
  for (const f of readdirSync(dir).filter(n => n.endsWith('.css'))) {
    for (const m of css(f).matchAll(/\{([^{}]*)\}/g)) {
      if (/infinite/.test(m[1])) assert.doesNotMatch(m[1], /filter\s*:\s*blur/, `${f}: an endless animation with a blur filter`);
    }
  }
});

// A one-letter glow class once matched the cells' `.c` rule and painted a box over the hero.
test('no glow class is a bare letter another stylesheet can style', () => {
  const view = readFileSync(new URL('../web/views/home.js', import.meta.url), 'utf8');
  assert.match(view, /class="hglow hg-\$\{k\}"/);
});
