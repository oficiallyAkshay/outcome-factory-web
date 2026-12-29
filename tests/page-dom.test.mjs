// The page on the test DOM (tests/helpers/dom.mjs) over a fake engine: what a draw keeps, what it draws from the state, and the
// wiring that goes through the dispatcher and the router (audit H1, M2, M3, L3, L5, L7, L9).
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { sizeGraph } from './helpers/boot.mjs';
import { makeEnv, engineRoutes, T } from './fe-env.mjs';
import { S, onDraw, flush, invalidate } from '../web/core/store.js';
import { draw, drawMarks } from '../web/draw.js';
import { dispatcher } from '../web/core/dispatch.js';
import { routeListener } from '../web/core/router.js';
import { readLayout, writeLayout, local } from '../web/core/persist.js';
import { graphState } from '../web/graph/camera.js';
import { viewModel } from '../web/core/vm.js';
import { applyRoute } from '../web/ctl/nav.js';
import { load } from '../web/ctl/load.js';
import { onCardLink, cardModels, findTo, arrangeMove, orderNodes } from '../web/ctl/graph.js';
import '../web/ctl/keys.js'; // Esc and Cmd+Z
import { menu, toggleHelp } from '../web/ctl/chrome.js';
import { createTicker } from '../web/card/tick.js';
import { isMoving } from '../web/model/tree.js';

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const dom = makeDom(INDEX);
dom.install();
dispatcher.install(dom.document);
// The test DOM has no layout: the graph canvas gets a size so the graph draws into it.
// A canvas draws nothing here (the review scribble asks for a 2d context).
sizeGraph(dom);

const tickets = [T('P', null, 'running', { job: 'outcome', body: 'Done when\n- [ ] it works\n' }), T('P-1', 'P', 'ready'), T('P-2', 'P', 'ready', { blockers: ['P-1'] }), T('Q', null, 'ready', { job: 'outcome' }), T('Q-1', 'Q', 'ready')];
const realST0 = globalThis.setTimeout;
afterEach(() => new Promise(r => realST0(r, 30))); // the reads a route change started have ended before the next scenario
async function page(hash) {
  const env = makeEnv(engineRoutes({ tickets }));
  onDraw(draw);
  env.loc.hash = hash; applyRoute(); await load();
  env.frame();
  return env;
}
const $ = id => dom.document.getElementById(id);
const key = init => dom.document.body.dispatchEvent(new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
const click = (el, init = {}) => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, ...init }));

test('a second draw with the graph shown keeps #graph-canvas, its children and the same .gworld node (H1)', async () => {
  const env = await page('#/graph');
  const box = $('graph-canvas'), world = box.querySelector('.gworld');
  assert.ok(world, 'the graph drew its world');
  const kids = [...box.children];
  box.classList.add('focus'); // a class the graph set after its draw
  S.gfind = ''; invalidate(); env.frame(); // the Find box opens: the page around the canvas changes
  assert.ok($('g-find'), 'the page changed around the canvas');
  assert.equal($('graph-canvas'), box, 'the same canvas');
  assert.equal(box.querySelector('.gworld'), world, 'the same world node');
  assert.deepEqual([...box.children], kids, 'every child stays');
  assert.ok(box.classList.contains('focus'), 'a class set after the draw stays');
});

test('the Find ring is drawn from S.findMark on every draw, survives a patch of its row, and ends with the state (no interval)', async () => {
  const env = await page('#/outcomes/P/tickets');
  const row = () => dom.document.querySelector('[data-ticket="P-1"]');
  assert.ok(row(), 'the tickets table lists P-1');
  S.findMark = 'P-1'; invalidate(); env.frame();
  assert.ok(row().classList.contains('find-hit'), 'the ring is on the row');
  S.tfilter = 'all'; S.railQ = 'P'; invalidate(); env.frame(); // a patch of the page
  assert.ok(row().classList.contains('find-hit'), 'a redraw keeps it');
  S.findMark = null; invalidate(); env.frame();
  assert.equal(dom.document.querySelectorAll('.find-hit').length, 0, 'it ends with the state');
  // findTo starts no interval: the ring ends on one timeout.
  await page('#/graph');
  const realSI = globalThis.setInterval, realST = globalThis.setTimeout, timeouts = []; let intervals = 0;
  globalThis.setInterval = (...a) => { intervals++; return realSI(...a); }; globalThis.setTimeout = (fn, ms) => { timeouts.push([fn, ms]); return 0; };
  try { findTo('P-1'); } finally { globalThis.setInterval = realSI; globalThis.setTimeout = realST; }
  assert.equal(intervals, 0);
  assert.equal(S.findMark, 'P-1');
  for (const [fn] of timeouts) fn(); // the ring's time is up
  assert.equal(S.findMark, null, 'one timeout ends it');
  drawMarks();
});

test('Edit layout is a mode: a move is kept as it is made, Cmd+Z takes it back, Reset layout clears it, Esc ends the mode (M3)', async () => {
  const env = await page('#/graph');
  const bar = () => dom.document.querySelector('[data-garr]');
  const btn = bar().querySelector('[data-act="garr:on"]');
  assert.ok(btn, 'the Edit layout button is in the tools bar, drawn by the view');
  assert.equal(bar().querySelector('[data-act="garr:reset"]').getAttribute('aria-hidden'), 'true', 'outside the mode Reset layout only holds its slot');
  const scope = btn.dataset.scope;
  click(btn); env.frame();
  assert.equal(S.garr.on, true); assert.equal(S.garr.scope, scope);
  assert.ok($('graph-canvas').classList.contains('arranging'));
  assert.equal(bar().querySelector('[data-act="garr:save"]'), null, 'no Save step');
  assert.ok(bar().querySelector('[data-act="garr:reset"]').disabled, 'Reset layout is off while no card is moved');
  arrangeMove('P', [40, 80]); env.frame(); // a drop (graph/input.js tells the controller through onArrange)
  assert.deepEqual(readLayout(local(), scope), { P: [40, 80] }, 'the move is kept at once, so a reload keeps it');
  arrangeMove('P', [96, 80]); env.frame();
  key({ key: 'z', metaKey: true }); env.frame();
  assert.deepEqual(readLayout(local(), scope), { P: [40, 80] }, 'Cmd+Z takes back the last move');
  const reset = bar().querySelector('[data-act="garr:reset"]');
  assert.equal(reset.disabled, false, 'a moved card turns Reset layout on');
  const old = graphState.scopes.get(scope).mem = new Map();
  click(reset);
  assert.equal(graphState.scopes.get(scope).mem, null, 'the remembered places are forgotten, so the next draw lays out afresh');
  env.frame();
  assert.deepEqual(readLayout(local(), scope), {}, 'the layout is gone');
  assert.notEqual(graphState.scopes.get(scope).mem, old, 'the draw laid them out again');
  assert.equal(S.garr.on, true, 'Reset layout keeps the mode on');
  key({ key: 'z', metaKey: true }); env.frame();
  assert.deepEqual(readLayout(local(), scope), { P: [40, 80] }, 'Cmd+Z takes back the reset too');
  key({ key: 'Escape' }); env.frame();
  assert.equal(S.garr.on, false, 'Esc ends the mode');
  assert.deepEqual(readLayout(local(), scope), { P: [40, 80] }, 'Esc keeps the layout as it is: each move is already saved');
  assert.ok(bar().querySelector('[data-act="garr:on"]'), 'the button shows off again');
  writeLayout(local(), scope, {});
});

test('Save layout and Esc end the mode, and the moves made in it stay saved', async () => {
  const env = await page('#/graph');
  const bar = () => dom.document.querySelector('[data-garr]'), hint = () => dom.document.querySelector('.gbar [role="status"].vh');
  const scope = bar().querySelector('[data-act="garr:on"]').dataset.scope;
  const acts = () => [...bar().querySelectorAll('button')].map(b => b.className.split(' ')[1]);
  writeLayout(local(), scope, { P: [10, 10] }); // a layout kept before the mode
  const before = acts();
  assert.equal(hint().textContent, '', 'no hint outside the mode');
  click(bar().querySelector('[data-act="garr:on"]')); env.frame();
  assert.deepEqual(acts(), before, 'the mode changes no slot');
  assert.equal(hint().textContent, 'Edit layout is on', 'a screen reader hears the mode');
  assert.doesNotMatch(dom.document.querySelector('.gbar').textContent, /Move cards|Drag a card/, 'no text says Move cards or how to drag');
  assert.match(bar().textContent, /Save layout/, 'the same button reads Save layout');
  assert.equal(bar().querySelector('[data-act="garr:cancel"]'), null);
  assert.ok(bar().querySelector('[data-act="garr:reset"]'), 'Reset layout stays');
  const ends = [() => click(bar().querySelector('[data-act="garr:off"]')), () => key({ key: 'Escape' })];
  for (const [i, end] of ends.entries()) {
    if (i) { click(bar().querySelector('[data-act="garr:on"]')); env.frame(); }
    arrangeMove('P', [40 + i, 80]); arrangeMove('Q', [500, 300 + i]); env.frame();
    end(); env.frame();
    assert.equal(S.garr.on, false, 'the Save layout button and Esc end the mode');
    assert.deepEqual(readLayout(local(), scope), { P: [40 + i, 80], Q: [500, 300 + i] }, 'the moves made in the mode stay saved');
    assert.ok(bar().querySelector('[data-act="garr:on"]'), 'the button shows off again');
    assert.deepEqual(acts(), before);
  }
  key({ key: 'z', metaKey: true }); env.frame();
  assert.deepEqual(readLayout(local(), scope), { P: [41, 80], Q: [500, 300] }, 'Cmd+Z still takes back a move after the mode ends');
  writeLayout(local(), scope, {});
});

test('a moved card stays where it was dropped after the next board update and a full redraw', async () => {
  const env = await page('#/graph');
  click(dom.document.querySelector('[data-garr] [data-act="garr:on"]')); env.frame();
  const scope = S.garr.scope, at = () => { const e = $('graph-canvas').querySelector('.gn[data-id="o:P"]'); return [e.style.left, e.style.top]; };
  arrangeMove('o:P', [640, 480]); env.frame();
  assert.deepEqual(at(), ['640px', '480px'], 'drawn at the drop');
  tickets.push(T('Q-2', 'Q', 'ready')); await load(); env.frame(); // a board update: a new ticket arrives
  assert.deepEqual(at(), ['640px', '480px'], 'the board update keeps it there');
  graphState.scopes.get(scope).mem = null; S.garr = { scope: null, on: false, undo: [] }; invalidate(); env.frame(); // the mode ends and the flow lays out afresh, as after a reload
  assert.deepEqual(at(), ['640px', '480px'], 'a fresh layout keeps it there too');
  tickets.pop(); writeLayout(local(), scope, {});
});

test('a reorder holds: a spot kept for a card of that column gives way to the new order', async () => {
  const env = await page('#/graph');
  click(dom.document.querySelector('[data-garr] [data-act="garr:on"]')); env.frame();
  const scope = S.garr.scope;
  arrangeMove('o:P', [640, 480]); arrangeMove('o:Q', [80, 900]); env.frame();
  await orderNodes({ moved: 'Q', col: ['Q', 'P'] }); env.frame();
  assert.deepEqual(readLayout(local(), scope), {}, 'no kept spot puts a reordered card back where it was');
  writeLayout(local(), scope, {});
});

test('the machine menu and the keys dialog are state the draw shows; the controller writes no DOM (M2)', async () => {
  const env = await page('#/graph');
  menu(true); assert.equal($('mm-menu').hidden, true, 'nothing changes before the draw'); env.frame();
  assert.equal(S.mm, true); assert.equal($('mm-menu').hidden, false); assert.equal($('mm-btn').getAttribute('aria-expanded'), 'true');
  assert.equal(dom.document.activeElement, $('mm-menu').querySelector('[role="menuitem"]'), 'the first item takes the focus');
  menu(false); env.frame(); assert.equal($('mm-menu').hidden, true);
  toggleHelp(true); env.frame();
  assert.equal($('help').hidden, false); assert.ok($('help-body').querySelector('[data-help-close]'), 'the dialog is drawn');
  toggleHelp(false); env.frame(); assert.equal($('help').hidden, true);
});

test('the machine menu\'s Changelog item opens the What\'s new page over the page under it', async () => {
  const env = await page('#/graph');
  menu(true); env.frame();
  const item = $('mm-menu').querySelector('[data-mm="log"]');
  assert.ok(item, 'the menu has a Changelog item');
  click(item);
  await new Promise(r => setTimeout(r, 0)); env.frame();
  assert.equal(S.mm, false, 'the pick closes the menu');
  assert.equal(S.wn?.open, true, 'the changelog page is open');
  assert.equal(S.wn.from, 'Graph', 'its Back names the page under it');
  S.wn = null;
});

test('a draw does not change the state: the rail follow is a count the draw remembers; the order numbers are S.nums (M2, L9)', async () => {
  const env = await page('#/outcomes/P');
  const before = S.railFollow;
  assert.ok(before > 0, 'the route change asked the rail to follow');
  invalidate(); env.frame(); invalidate(); env.frame();
  assert.equal(S.railFollow, before, 'the draw left it as it was');
  S.nums = false; invalidate(); env.frame();
  assert.ok(dom.document.body.classList.contains('no-nums'));
  click(dom.document.createElement('button')); // a stray click changes nothing
  S.nums = true; invalidate(); env.frame();
  assert.equal(dom.document.body.classList.contains('no-nums'), false);
  S.r = { ...S.r, view: 'new' }; invalidate(); flush();
  assert.equal(dom.document.querySelector('.vbar').hidden, true, 'New outcome hides the view tabs through one switch');
  assert.equal(dom.document.querySelector('.vbar').style.display, '', 'not a second one');
});

test('the route is applied once per move: Back fires popstate and hashchange, the listener runs once (L3)', () => {
  let hash = '#/a', n = 0;
  const { routed, fromAddress } = routeListener(() => { n++; }, () => hash);
  routed(); assert.equal(n, 1);
  fromAddress(); assert.equal(n, 1, 'the same address is not applied again');
  hash = '#/b'; fromAddress(); fromAddress(); assert.equal(n, 2, 'popstate then hashchange for one Back: once');
  routed(); assert.equal(n, 3, 'go() and replace() always apply');
});

test('a click on a card\'s link on the graph is the graph controller\'s: it navigates through the router and keeps the click from the canvas (M3)', async () => {
  const env = await page('#/graph');
  const a = dom.document.createElement('a'); a.setAttribute('data-oc-go', ''); a.dataset.kidId = 'Q'; a.setAttribute('href', '#/outcomes/Q');
  dom.document.body.append(a);
  let canvasSaw = 0; const canvas = $('graph-canvas'); canvas.append(a);
  canvas.addEventListener('click', () => { canvasSaw++; });
  const pushed = env.hist.pushed.length;
  click(a);
  assert.equal(canvasSaw, 0, 'the canvas never sees it');
  assert.equal(env.hist.pushed.length, pushed + 1, 'one history entry, through router.go');
  assert.equal(S.r.ticket, 'Q'); assert.equal(S.r.view, 'graph');
  a.remove();
  // The function itself, elsewhere than the graph: it stops the event and leaves the link to the browser.
  S.r = { ...S.r, view: 'outcomes' };
  let stopped = false, prevented = false;
  onCardLink({ target: { closest: s => (s === '[data-oc-go]' ? a : null) }, stopPropagation() { stopped = true; }, preventDefault() { prevented = true; } });
  assert.equal(stopped, true); assert.equal(prevented, false);
});

test('the one tick runs only while the page holds something it works on (L5)', () => {
  let made = 0, cleared = 0, need = true;
  const t = createTicker({ setInt: () => ++made, clearInt: () => { cleared++; }, need: () => need });
  t.wake(); assert.equal(t.running, true);
  need = false; t.run(); assert.equal(t.running, false, 'a tick with nothing to do stops it'); assert.equal(cleared, 1);
  t.wake(); assert.equal(t.running, false, 'woken with nothing to do, it stays off'); assert.equal(made, 1);
});

test('the hover chain\'s card models are built once per view model; the running set is built once per outcome map (L7)', async () => {
  await page('#/graph');
  const a = cardModels(), m1 = a.get('P');
  assert.ok(m1, 'a card model'); assert.equal(cardModels().get('P'), m1, 'the same model on the next hover');
  assert.equal(a.get('nope'), undefined);
  S.gfind = 'x'; invalidate(); viewModel();
  const byOut = viewModel().outById;
  assert.equal(isMoving(byOut.P, { byOut }), isMoving(byOut.P, { byOut }));
});

test('a level whose view was reset is drawn again on the next draw, even when nothing it shows changed (no crash on a null view)', async () => {
  const env = await page('#/graph');
  const { resetGraph } = await import('../web/graph/camera.js');
  const { gscope } = await import('../web/core/model.js');
  resetGraph(gscope());
  invalidate(); env.frame();
  assert.ok(graphState.scopes.get(gscope()).view, 'the level has a view again');
  assert.ok($('graph-canvas').querySelector('.gworld'));
});

test('a badge outside the graph flips when its step text changes: it is keyed by its outcome card, not its own words', async () => {
  const { flipCheck, flipKey } = await import('../web/card/steps.js');
  const host = dom.document.createElement('div'); dom.document.body.append(host);
  const html = t => `<div class="oc review" data-oc="O-1"><div class="oc-badges"><div class="oc-badge rev"><span>${t}</span></div></div></div>`;
  host.innerHTML = html('Reading the diff'); flipCheck(host);
  const sp = () => host.querySelector('.oc-badge.rev > span');
  assert.equal(flipKey(sp()), 'oc:O-1:badge:');
  host.innerHTML = html('Running the tests'); flipCheck(host);
  assert.ok(sp().classList.contains('flip'), 'the new words flip in');
  host.remove();
});

test('Needs you before the first read shows the loading shape, never "No questions"', async () => {
  const env = await page('#/needs');
  const had = S.tickets; S.tickets = null; invalidate(); env.frame();
  const html = $('main').innerHTML;
  S.tickets = had; invalidate(); env.frame();
  assert.doesNotMatch(html, /No questions/, 'an unread list is not an empty one');
  assert.match(html, /skel/, 'the loading shape');
});
