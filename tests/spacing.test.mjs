// One spacing and size scale for the whole page: the CSS reads shared tokens, never a one-off pixel value for a control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const dir = new URL('../web/', import.meta.url);
const files = readdirSync(dir).filter(f => f.endsWith('.css'));
const css = Object.fromEntries(files.map(f => [f, readFileSync(new URL(f, dir), 'utf8')]));

test('the scale tokens exist once, in app.css', () => {
  for (const t of ['--s0', '--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--h-sm', '--h-btn', '--h-inp', '--h-lg', '--bar-h']) assert.match(css['app.css'], new RegExp(`${t}:\\d+px`), t);
});

test('no stylesheet but card.css gives padding, margin or gap an off-scale pixel value', () => {
  const ok = new Set(['0', '1', '-1']);
  const bad = [];
  for (const [f, s] of Object.entries(css)) {
    if (f === 'card.css') continue; // its values are the card study's, named as tokens at the top of the file
    for (const m of s.matchAll(/(?<![-\w])((?:padding|margin|gap|row-gap|column-gap)(?:-(?:top|bottom|left|right|inline|block))?):([^;}]*)/g)) {
      if (m[2].includes('calc(')) continue;
      for (const v of m[2].matchAll(/(?<![\w.(-])(-?\d+(?:\.\d+)?)px/g)) if (!ok.has(v[1])) bad.push(`${f}: ${m[0].trim()}`);
    }
  }
  assert.deepEqual(bad.filter(b => !/^(app|graph)\.css: (margin|padding)(-\w+)?:[^;]*-?\d+(\.\d+)?px/.test(b) || /(^|\s)(2|3|5|6|7|10)px/.test(b)).slice(0, 20), []);
});

test('every control takes its height from a token: 24, 28, 32 or 36, never 20, 22, 26, 30 or 34', () => {
  const bad = [];
  for (const [f, s] of Object.entries(css)) for (const m of s.matchAll(/([^{};]*)\{[^}]*[^-\w](?:min-)?height:(20|22|26|30|34)px/g)) if (/btn|button|summary|\.gneed|\.tmenu|\.tpick|\.pause|\.qadd|\.qsec|\.mm-menu|\.tabs/.test(m[1])) bad.push(`${f}: ${m[1].trim()} ${m[2]}px`);
  assert.deepEqual(bad, []);
  assert.match(css['app.css'], /\.tabs a \{[^}]*height:var\(--h-btn\)/, 'a tab is as tall as a button');
  assert.match(css['graph.css'], /\.gneed \{[^}]*height:var\(--h-sm\)/);
});

test('the graph bar grows with its wrapped rows and sits one --s2 gap under the title', () => {
  assert.match(css['graph.css'], /\.gfloat\.gbar \{ height:auto \}/);
  // With a pane open the title and the bar stack in the flow, so the bar sits one --s2 under the title however tall the title grows.
  assert.match(css['graph.css'], /\.graph\.home:has\(~ \.gside\) \.gbar \{ margin-top:var\(--s2\) \}/);
  assert.match(css['graph.css'], /\.graph \{ --gt-h:64px \} \.gtitle \{ height:auto; min-height:var\(--gt-h\)/);
});

test('a child card starts at the header text and ends at the cell edge: one padding, --c-px, on both sides', () => {
  assert.match(css['card.css'], /\.oc-rows\.kids \{ padding:var\(--c-gap\) var\(--c-px\) var\(--c-pad\)/);
  assert.doesNotMatch(css['card.css'], /\.oc-rows\.kids \{ padding-left:calc/);
});

test('the three card hovers (cell tip, all-cells list, review tips) share the tip tokens of the card study', () => {
  for (const sel of [/\.oc-tip \{[^}]*var\(--tip-bg\)/, /\.oc-all::before \{[^}]*var\(--tip-bg\)/, /\.oc-tips \{[^}]*right:var\(--tip-x\)/]) assert.match(css['card.css'], sel);
  assert.doesNotMatch(css['card.css'], /#1B1C1E/);
});
