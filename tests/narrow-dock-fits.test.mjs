// A layout pass at 420 and 1000 px: on a phone the graph's tools dock under the canvas, so no card lies under a
// tool, and an open outcome's pane and its tickets table fit the width they get (fits-narrow-windows).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
const phone = css.slice(css.indexOf('@media (max-width:760px) {\n  .gmini'));

test('on a phone the tool bar is part of the page flow under the canvas, and the meters are a row of it', () => {
  assert.match(phone, /\.graph\.home \.gbar \{ position:relative; left:auto; right:auto; top:auto; bottom:auto; flex:none;/);
  assert.doesNotMatch(phone, /\.graph\.home \.gbar \{[^}]*bottom:var\(--s3\); width:auto/, 'no longer floats at the foot over the canvas');
  assert.match(phone, /\.graph\.home \.gbar \.gmtrs \{ position:static; flex:1 1 100%;/);
});

test('a pane held beside an open question keeps 400 px, the width its content needs', () => {
  assert.equal([...css.matchAll(/max\(400px, 100% - 1040px\)/g)].length, 2, 'the pane and the title column share it');
  assert.doesNotMatch(css, /max\(360px, 100% - 1040px\)/);
});

test('the tickets table drops its Updated column and wraps its cells in a narrow pane', () => {
  assert.match(css, /@media \(max-width:700px\) \{ table\.tk td\.tt \{ min-width:120px \} table\.tk td\.nowrap \{ white-space:normal \} table\.tk tr > :last-child \{ display:none \} \}/);
  assert.match(css, /\.graph:has\(\.qnode\.on\) ~ \.gside table\.tk tr > :last-child \{ display:none \}/, 'also when an open question holds the pane to 400 px');
});
