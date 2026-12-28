// The collapsed done count and the +N chip are drawn as tall as a ticket cell: the cell keeps a transparent 3 px border as its press
// area and clips its fill to the padding box, so a chip that sets its fill with the `background` shorthand (which resets the clip)
// would paint the full 24 px instead of 18.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const css = readFileSync(join(fileURLToPath(new URL('..', import.meta.url)), 'web/card.css'), 'utf8');
const body = sel => {
  const rules = [...css.matchAll(/^([^{}\n]+)\{([^}]*)\}/gm)].filter(m => m[1].trim() === sel);
  assert.ok(rules.length, `rule ${sel} exists`);
  return rules.map(m => m[2]).join(';');
};

for (const sel of ['.oc-tk.more', '.oc-tk.more.done']) {
  test(`${sel} fills with background-color so the fill stays clipped to the padding box`, () => {
    const b = body(sel);
    assert.match(b, /background-color\s*:/);
    assert.doesNotMatch(b, /(^|[;\s])background\s*:/);
  });
}

test('the press area of every cell and chip stays 24 px tall', () => {
  assert.match(body('.oc-tk'), /border-width:3px/);
  assert.match(body('.oc-tk'), /background-clip:padding-box/);
  assert.match(body('.oc-tk.more'), /height:calc\(var\(--cell\) \+ 6px\)/);
});
