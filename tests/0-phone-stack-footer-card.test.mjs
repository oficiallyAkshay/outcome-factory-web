// At phone width the What's new card joins the page after the footer, so the machines card and the card never cover each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../web/whatsnew.css', import.meta.url), 'utf8');
const phone = css.slice(css.lastIndexOf('@media (max-width:760px)'));

test('on a phone the What\'s new card is in the page flow, not fixed over the footer', () => {
  assert.match(phone, /\.wn-corner \{[^}]*position:static/);
  assert.match(phone, /#main \{ margin-bottom:0/);
  assert.match(phone, /height:auto/);
});
