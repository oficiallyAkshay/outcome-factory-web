import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Cmd plus at 200% makes the page 680 by 430 px: the graph's narrow layouts must keep every control inside the window.
const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');

test('in the narrow layout the meters strip is a row of the docked toolbar, not a strip over the canvas', () => {
  const narrow = css.slice(css.indexOf('@media (max-width:760px) {\n  .gmini'));
  assert.match(narrow.slice(0, narrow.indexOf('\n}')), /\.graph\.home \.gbar \.gmtrs \{ position:static; flex:1 1 100%/);
});

test('beside an open pane, Frame, Edit layout and the slot buttons wrap inside their float', () => {
  assert.match(css, /\.graph:has\(~ \.gside\) \.garr \{ flex-wrap:wrap; min-width:0; max-width:100% \}/);
  assert.match(css, /\.graph:has\(~ \.gside\) \.gt-row \{ flex-wrap:wrap/);
  assert.match(css, /\.graph\.home:has\(~ \.gside\) \.gbody \{ overflow-y:auto/, 'a float column taller than the window scrolls');
});
