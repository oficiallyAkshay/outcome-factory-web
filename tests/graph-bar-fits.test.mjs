// The graph's floating chrome shares one corner without bounds (fits-narrow-windows): the tools bar hugs its tools, drops its
// separators and the zoom readout at 1100 px or less, Find opens under the bar with the beacon away, and the beacon lies under the meters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { graphHtml } from '../web/views/graph-chrome.js';

const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
const o = { id: 'o1', key: 'P', kind: 'outcome', title: 'Outcome one', asks: 1, live: [] };
const data = { nodes: [o], links: [], columns: [], lanes: true, streams: [{ id: 'outcome-factory', n: 10 }, { id: 'web', n: 3 }] };
const bar = h => h.match(/<div class="gfloat gcam gbar"[^]*$/)[0];
const rule = sel => [...css.matchAll(new RegExp(`(?:^|\\n|\\} )${sel.replace(/[.*()~>:]/g, '\\$&')} \\{([^}]*)\\}`, 'g'))].map(m => m[1]).join(';');

test('the bar holds its switches as one row and its tools as another, so its box is the wider row', () => {
  const h = graphHtml(data, { ws: 'outcome-factory', nums: true, meters: true });
  assert.match(bar(h), /^<div class="gfloat gcam gbar" role="toolbar" aria-label="Graph tools"><span class="gsws"><button[^]*?<\/span><span class="gnav">/);
  assert.match(rule('.gbar'), /display:grid/);
  assert.match(rule('.gbar'), /width:max-content/);
  assert.match(rule('.gbar'), /max-width:calc\(100% - min\(40%, 560px\)/, 'still bounded by the title column');
  assert.match(css, /\.graph:has\(~ \.gside\) \.gbar \{ display:flex; flex-wrap:wrap/, 'beside a pane the bar is one packed row again');
  assert.match(css, /\.graph:has\(~ \.gside\) \.gsws \{ display:contents \}/);
});

test('at 1100 px or less the separators and the 100% readout are hidden', () => {
  const m = css.match(/@media \(max-width:1100px\) \{ \.gbar \.vsep, \.gbar \.gz \{ display:none \} \}/);
  assert.ok(m, 'one media rule hides both');
});

test('Find opens in the bar, under it; the beacon is not drawn while Find is open', () => {
  const open = graphHtml(data, { ws: 'outcome-factory', search: '', hits: [] });
  assert.match(bar(open), /<div class="gfloat gfind" role="search">/, 'Find is a child of the bar');
  assert.doesNotMatch(open, /gbeacon|gneed/, 'no beacon while Find is open');
  const shut = graphHtml(data, { ws: 'outcome-factory' });
  assert.match(shut, /gbeacon/, 'the beacon is back when Find is shut');
  assert.doesNotMatch(shut, /class="gfloat gfind"/);
  assert.match(rule('.gbar > .gfind'), /top:calc\(100% \+ var\(--s2\)\)/, 'under the bar');
  assert.match(css, /\.gbar:has\(> \.gfind\) > \.gmtrs \{ visibility:hidden \}/, 'the meters strip gives way to it');
});

test('the needs pill lies under the meters strip: the bar follows the title column at one level, the pill sits at the back', () => {
  assert.doesNotMatch(rule('.gbar'), /z-index/, 'the bar keeps the floats\' level, under an open card line');
  assert.match(rule('.gleft > .gbeacon'), /z-index:var\(--z-back\)/);
  assert.ok(graphHtml(data, { ws: 'outcome-factory' }).indexOf('gleft') < graphHtml(data, { ws: 'outcome-factory' }).indexOf('gfloat gcam gbar'), 'the bar is drawn after the title column');
  assert.match(css, /\.gleft:has\(\.wsdd\[open\]\) \{ z-index:var\(--z-open\) \}/, 'the open stream list still lies over the bar');
});
