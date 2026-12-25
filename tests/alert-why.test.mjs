// An alert the Mac app shows names the step that raised it and the screen it is on (the fault report reads both).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { graphHtml } from '../web/views/graph-chrome.js';

const data = { nodes: [{ id: 'o1', kind: 'outcome', key: 'o1', title: 'An outcome', d: 0 }], links: [] };

test('the graph notice carries the word of its step, notice when none is given', () => {
  assert.match(graphHtml(data, { msg: 'Could not link: a loop.', msgWhy: 'link_loop' }), /role="alert" data-why="link_loop"/);
  assert.match(graphHtml(data, { msg: 'x' }), /data-why="notice"/);
});

test('the page script sends the screen, and the draw sets it', () => {
  assert.match(readFileSync(new URL('../mac/faults.swift', import.meta.url), 'utf8'), /view:document\.documentElement\.getAttribute\('data-view'\)/);
  assert.match(readFileSync(new URL('../web/draw.js', import.meta.url), 'utf8'), /documentElement\.dataset\.view = S\.r\.view/);
});
