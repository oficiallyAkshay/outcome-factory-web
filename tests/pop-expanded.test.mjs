import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('a card opened from a compound card row shows its rows with no second hover', () => {
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  assert.match(css, /\.oc-pop \.oc \.oc-rows, \.oc-pop \.oc\.done \.oc-rows, [^{]*\{ display:grid; position:static/);
});
