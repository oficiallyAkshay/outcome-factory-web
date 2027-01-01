// The graph header, ribbon and footer hold in every state of the approved design (docs/design/graph-chrome): the side panel open, meters not yet
// answered, a 1000 px window, a machine that was not read, meters with no remote. The real page in headless Chrome on the ?demo engine with its
// own machine meters (tests/helpers/chrome-page.mjs); skips with no Chrome. The ribbon markup itself is checked with no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { graphHtml } from '../web/views/graph-chrome.js';
import { chrome, withGraph, manyCells, meterBody, reading } from './helpers/chrome-page.mjs';

const skip = !chrome && 'no Chrome here';
const two = (more = {}, far = {}) => meterBody({ remote: { name: 'Prod Mac', ...reading({ load: { one: 0.4, five: 0.4, fifteen: 0.4 }, ...far }) }, ...more });
const RECTS = `(() => { const R = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
  return { header: R('header.tb'), ribbon: R('.gleft .gtitle'), edit: R('.gbar .gsplit'), canvas: R('.gcanvas'), foot: R('#foot'), pane: R('.gside'), text: document.querySelector('#foot').innerText }; })()`;

test('the ribbon, with no slots read, still holds pause, picker, slot squares and the minus and plus buttons', () => {
  const h = graphHtml({ nodes: [{ id: 'o1', key: 'P', kind: 'outcome', title: 'One', asks: 0, live: [] }], links: [], columns: [], lanes: true, streams: [] }, { ws: 'games', wsPause: { id: 'games', off: false, label: 'workstream' } });
  const ribbon = h.match(/<div class="gfloat gtools gtitle[^"]*">[^]*?(?=<div class="gfloat gcam gbar")/)[0];
  assert.match(ribbon, /gtitle one/, 'the ribbon parts, in the one title card');
  assert.match(ribbon, /class="hstate"/, 'pause');
  assert.match(ribbon, /class="wssw"><b class="gt"[^>]*>Games<\/b>/, 'the picker word');
  assert.ok((ribbon.match(/<i class="c n"/g) ?? []).length >= 2, 'slot squares');
  assert.match(ribbon, /aria-label="One fewer slot" disabled/);
  assert.match(ribbon, /aria-label="One more slot" disabled/);
  const all = graphHtml({ nodes: [{ id: 'o1', key: 'P', kind: 'outcome', title: 'One', asks: 0, live: [] }], links: [], columns: [], lanes: true, streams: [] }, {});
  assert.match(all, /One fewer slot/, 'All outcomes holds the same parts');
});

test('side panel open: the ribbon keeps its place under the header and Edit layout keeps its place', { skip, timeout: 120000 }, async () => {
  const shut = await withGraph({ meters: two() }, ({ evalIn }) => evalIn(RECTS));
  const open = await withGraph({ meters: two(), pane: true }, ({ evalIn }) => evalIn(RECTS));
  assert.ok(open.pane, 'the pane is open');
  assert.deepEqual(open.ribbon, shut.ribbon, 'the ribbon does not move');
  assert.equal(open.ribbon.t, open.header.b, 'the ribbon sits directly under the header');
  assert.equal(open.ribbon.w, shut.ribbon.w, 'and is as wide');
  assert.deepEqual(open.edit, shut.edit, 'Edit layout does not move');
  assert.ok(open.edit.r <= open.canvas.r && open.edit.t >= open.ribbon.b, 'Edit layout floats at the top right, under the ribbon');
  assert.equal(open.pane.t, open.ribbon.b, 'the pane starts under the ribbon, not over it');
});

test('Edit layout floats over the canvas: no empty row, the canvas starts directly under the ribbon (pane or not)', { skip, timeout: 120000 }, async () => {
  for (const pane of [false, true]) {
    const r = await withGraph({ meters: two(), pane }, ({ evalIn }) => evalIn(RECTS));
    assert.equal(r.canvas.t, r.ribbon.b, `the canvas starts at the ribbon's foot (pane ${pane})`);
    assert.ok(r.edit.t > r.canvas.t && r.edit.b < r.canvas.b, 'Edit layout lies over the canvas');
  }
});

test('meters that have not answered: the ribbon holds its parts and the footer keeps its place and says Reading…', { skip, timeout: 120000 }, async () => {
  const r = await withGraph({ meters: null }, async ({ evalIn }) => ({ ...(await evalIn(RECTS)), parts: await evalIn(`({ pause: !!document.querySelector('.gtitle .hstate'), picker: !!document.querySelector('.gtitle .wssw'), cells: document.querySelectorAll('.gtitle .wscells .tb-cell, .gtitle .wscells .cell, .gtitle .wscells i').length, steps: document.querySelectorAll('.gtitle .slstep').length })`) }));
  assert.ok(r.parts.pause && r.parts.picker && r.parts.cells >= 1 && r.parts.steps === 2, `the ribbon parts: ${JSON.stringify(r.parts)}`);
  assert.ok(r.foot && r.foot.h >= 56, 'the footer is shown, at its height');
  assert.match(r.text, /Reading…/);
  const calm = await withGraph({ meters: two() }, ({ evalIn }) => evalIn(RECTS));
  assert.equal(r.foot.t, calm.foot.t, 'and in the same place as when the meters answered');
});

test('at 1000 px no footer figure, name or group lies over another', { skip, timeout: 120000 }, async () => {
  const boxes = await withGraph({ width: 1000, cells: manyCells, meters: two({ disk: { total: 460 * 1024 ** 3, free: 0.2 * 460 * 1024 ** 3 } }, { load: { one: 3.8, five: 3, fifteen: 3 } }) }, ({ evalIn }) => evalIn(`[...document.querySelectorAll('#foot .fm, #foot .fl, #foot .tb-cells-g, #foot .tb-cells-n')].filter(e => e.getClientRects().length).map(e => { const r = e.getBoundingClientRect(); return { n: e.className.split(' ')[0] + ':' + e.textContent.trim().slice(0, 12), l: r.left, r: r.right, t: r.top, b: r.bottom, g: !!e.closest('.tb-cells-g'), own: e.classList.contains('tb-cells-g') }; })`));
  assert.ok(boxes.length >= 8, 'the figures are drawn');
  // A figure and a group's own parts sit inside their group; two figures of any groups, and two groups, never meet.
  const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
    if (a.own !== b.own && (a.own || b.own)) continue; // a group holds its own figures
    assert.ok(!hit(a, b), `${a.n} and ${b.n} overlap`);
  }
});

test('a remote that answers with an error shows Not read, and meters with no remote show one machine only', { skip, timeout: 120000 }, async () => {
  const bad = await withGraph({ meters: two({ remote: { name: 'Prod Mac', error: 'timed out' } }) }, ({ evalIn }) => evalIn(RECTS));
  assert.match(bad.text, /Prod Mac:\s*Not read/);
  assert.doesNotMatch(bad.text, /–/, 'no row of dashes');
  const one = await withGraph({ meters: meterBody() }, ({ evalIn }) => evalIn(RECTS));
  assert.match(one.text, /Dev Mac/);
  assert.doesNotMatch(one.text, /Prod Mac|Not read/, 'one machine only');
});

test('the Edit layout menu opens from its caret', { skip, timeout: 120000 }, async () => {
  const open = await withGraph({ meters: two(), before: `document.querySelector('.gopt summary').click()` }, ({ evalIn }) => evalIn(`[...document.querySelectorAll('.gopt[open] .gopt-m .gsw')].map(e => e.textContent.trim())`));
  assert.deepEqual(open, ['Hide done', 'Order numbers', 'Short card height']);
});

test('the Height row shortens the ticket rows on a card', { skip, timeout: 120000 }, async () => {
  const rowH = `getComputedStyle(document.querySelector('.oc') || document.body).getPropertyValue('--row-h').trim()`;
  const r = await withGraph({ meters: two(), before: `document.querySelector('.gopt summary').click()` }, async ({ evalIn, nap }) => {
    const before = await evalIn(rowH);
    await evalIn(`document.querySelector('[data-act="gheight"]').click()`); await nap(300);
    return { before, after: await evalIn(rowH), on: await evalIn(`document.body.classList.contains('short-cards')`) };
  });
  assert.equal(r.on, true); assert.equal(r.before, '32px'); assert.equal(r.after, '24px');
});
