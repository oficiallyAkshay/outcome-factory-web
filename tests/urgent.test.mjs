// Urgent fixes: the engine's tickets of tracker priority 1 draw the picked looks (fast lane, dimmed streams, slot meter
// and its list, the mark on a card), from one answer (model/urgent.js), and nothing of them shows with no urgent fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { urgentFixes } from '../web/model/urgent.js';
import { runOrder } from '../web/model/tickets.js';
import { liveData } from '../web/model/home-data.js';
import { homeHtml } from '../web/views/home.js';
import { meterHtml, popHtml } from '../web/views/urgent.js';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';
import { S, invalidate, resetDraw } from '../web/core/store.js';
import { viewModel } from '../web/core/vm.js';
import { load } from '../web/ctl/load.js';
import { urgentList } from '../web/ctl/chrome.js';
import { makeEnv, engineRoutes } from './fe-env.mjs';
import { ticketRow } from './helpers/rows.mjs';

// The engine's ticket records, in the shape the live engine sends (tests/fixtures/window-board.json, captured from GET /api/tickets): two ready
// tickets and a running one under OF-1, then a ready ticket whose tracker priority is set. `priority` is the engine's own field (1 Urgent).
const live = JSON.parse(readFileSync(new URL('./fixtures/window-board.json', import.meta.url), 'utf8'));
const more = [{ ...live.tickets.find(t => t.id === 'OF-5'), id: 'OF-7', title: 'A later ready ticket' }, { ...live.tickets.find(t => t.id === 'OF-5'), id: 'OF-8', title: 'The urgent fix' }];
const board = (urgent = {}) => [...live.tickets, ...more].map(t => ({ ...t, intent: t.parent ? 'open' : t.intent, ...(urgent[t.id] ? { priority: urgent[t.id] } : { priority: 0 }) }));
const lanes = { lanes: [{ id: 'main', slots: 2, used: 1 }] };
const read = (ts, o = {}) => urgentFixes(ts, { after: runOrder(ts, [], lanes), next: [], laneCfg: lanes, stats: live.stats, typicalMs: 10 * 6e4, ...o });

test('a ready ticket with tracker priority 1 is an urgent fix, and the tickets it went ahead of are named', () => {
  const u = read(board({ 'OF-8': 1 }));
  assert.equal(u.count, 1);
  assert.deepEqual(u.fixes.map(f => [f.id, f.stage, f.stream]), [['OF-8', 'ready', 'main']]);
  assert.deepEqual(u.fixes[0].jumped, ['OF-5', 'OF-7'], 'it stood after both before it was urgent');
  assert.equal(u.pushedBack, 2);
  assert.deepEqual(u.slots, { used: 1, total: 2 });
  assert.equal(u.resumeMs, 10 * 6e4, 'one fix, two slots: one typical run');
});
test('a running urgent fix counts as running and went ahead of nothing; a done, stopped or priority 2 ticket is no urgent fix', () => {
  const u = read(board({ 'OF-3': 1 }));
  assert.deepEqual([u.running, u.ready, u.pushedBack, u.resumeMs], [1, 0, 0, 0]);
  assert.equal(read(board({ 'OF-2': 1, 'OF-6': 1, 'OF-5': 2 })), null, 'done, stopped and High are not urgent fixes');
  assert.equal(read(board()), null, 'no urgent fix: no answer, so no look draws');
});
test('five urgent fixes: running first, then by id, and the fixes together push back each ticket once', () => {
  const ts = board({ 'OF-3': 1, 'OF-5': 1, 'OF-7': 1, 'OF-8': 1, 'OF-9': 1 });
  const u = read(ts);
  assert.deepEqual(u.fixes.map(f => f.id), ['OF-3', 'OF-5', 'OF-7', 'OF-8'].concat([]), 'OF-9 is an outcome with no job: not a fix the engine starts');
  assert.equal(new Set(u.fixes.flatMap(f => f.jumped)).size, u.pushedBack);
});

const home = (u, extra = {}) => {
  const T = (id, lane, o = {}) => ticketRow(id, undefined, 'ready', { lane, job: 'build', rank: 0, blockers: [], created: 0, updated: 0, ...o });
  const tickets = [T('OF-5', 'main'), T('OF-11', 'side'), T('OF-4', 'side', { job: 'owner', stage: 'waiting' })];
  const cfg = { lanes: [{ id: 'main', name: 'Main', slots: 2, used: 1, mode: 'live' }, { id: 'side', name: 'Side', slots: 1, used: 0, mode: 'live' }], cap: 4 };
  const D = liveData({ tickets, asking: new Set(['OF-4']), laneCfg: cfg, cells: { local: [null, null], limits: { remote: 0 } }, meters: null, ends: null, tally: [{ id: 'main', signs: [], ideas: 0 }, { id: 'side', signs: [], ideas: 0 }], now: 0, paused: false });
  return homeHtml(D, { now: 0, urgent: u, ...extra });
};
test('Home lists the urgent fixes in their own tab, a chip on the stream with the fix and a dim on every other; with no fix none of it', () => {
  const u = read(board({ 'OF-8': 1 }));
  const h = home(u), t = home(u, { tab: 'urgent' });
  assert.match(h, /data-act="hxtab:urgent" aria-selected="false">Urgent <span class="ug-n">1<\/span>/, 'a third tab, with the count');
  assert.doesNotMatch(h, /ug-lane|class="ug-fx"/, 'the timeline no longer holds the list');
  assert.match(t, /data-tab="urgent"[^]*class="ug-lane"[^>]*aria-label="1 urgent fix"/); assert.doesNotMatch(t, /class="hx-rows"/);
  assert.match(t, /OF-8<\/span><span class="ug-t">The urgent fix/);
  assert.match(t, /went ahead of 2 tickets/);
  assert.match(h, /class="hx-row [^"]*ug-hot"[^]*title="1 urgent fix first"[^]*class="hx-row [^"]*ug-wait"/, 'the stream with the fix is lit, the other waits');
  assert.match(t, /The rest resumes about <span class="tm" data-since="600000" data-mode="eta">/);
  const none = home(null, { tab: 'urgent' });
  assert.match(none, /data-tab="timeline"/, 'the last fix ended while its tab was open: the timeline shows');
  assert.doesNotMatch(none, /ug-|urgent/i, 'no urgent fix, nothing of the look');
});
test('a dimmed stream keeps its question chip and its counts at full strength', () => {
  const h = home(read(board({ 'OF-8': 1 })));
  const wait = h.slice(h.indexOf('ug-wait'));
  assert.match(wait, /class="hx-ask"|data-ask=/, 'its question is still drawn');
  const css = readFileSync(new URL('../web/urgent.css', import.meta.url), 'utf8');
  const rule = sel => css.split('\n').filter(l => l.startsWith(sel));
  assert.ok(!rule('.hx-row.ug-wait {').concat(rule('.hrow.ug-wait {')).some(l => /opacity|filter/.test(l)), 'the row itself is never faded');
  assert.ok(!/\.ug-wait[^{]*\.hask[^{]*\{[^}]*opacity/.test(css), 'the question chip is never faded');
  assert.match(css, /\.hrow\.ug-wait \.hout[^{]*\{ opacity:\.7 \}/, 'the quiet counts keep 70 percent or more, so they stay readable');
});
test('the bar meter shows a cell for each slot, the urgent ones filled, and its list names each fix, what waits and when the rest resumes', () => {
  const u = read(board({ 'OF-3': 1, 'OF-8': 1 }));
  const m = meterHtml(u, false);
  assert.match(m, /id="ug-btn"[^>]*aria-expanded="false"[^>]*aria-label="2 urgent fixes run first: 1 of 2 slots on urgent fixes"/);
  assert.equal((m.match(/class="ug-cell on"/g) ?? []).length, 1);
  assert.equal((m.match(/class="ug-cell[ "]/g) ?? []).length, 2);
  const p = popHtml(u);
  assert.match(p, /OF-3[^]*OF-8[^]*2 tickets wait\. The rest resumes about/);
});
test('every view: the view model gives the answer, and the meter button opens and closes the list', async () => {
  const ts = board({ 'OF-8': 1 });
  makeEnv(engineRoutes({ tickets: ts, extra: { '/api/lanes': { lanes: [{ id: 'main', name: 'Main', mode: 'on', slots: 2, running: 1, max: 2 }] }, '/api/stats': live.stats } }));
  S.r = { ...S.r, view: 'home' };
  await load(); resetDraw(); invalidate();
  const vm = viewModel();
  assert.equal(vm.urgent?.count, 1, 'the page reads the engine ticket with priority 1');
  assert.equal(vm.ctx.urgent, vm.urgent, 'the cards read the same answer');
  assert.equal(S.ug, false);
  urgentList(true); assert.equal(S.ug, true);
  urgentList(false); assert.equal(S.ug, false);
});
test('a card that holds an urgent fix carries the mark, and its hover lists what the fix went ahead of; other cards carry none', () => {
  const u = read(board({ 'OF-8': 1 }));
  const o = { id: 'OF-1', title: 'One', head: { id: 'OF-1' }, kids: [{ id: 'OF-5', stage: 'ready' }, { id: 'OF-8', stage: 'ready' }], lines: [], asks: [], live: [], reached: false };
  const m = cardModel(o, { 'OF-1': o }, { ctx: { reading: new Map(), urgent: u } });
  assert.deepEqual(m.urgent, { n: 1, jumped: ['OF-5', 'OF-7'] });
  const h = cardHtml(m);
  assert.match(h, /class="oc ug-urgent"|class="oc[^"]* ug-urgent"/);
  assert.match(h, /class="ug-mk"[^>]*>[^]*Urgent fix · went ahead of 2[^]*Went ahead of[^]*OF-5/);
  const plain = cardHtml(cardModel(o, { 'OF-1': o }, { ctx: { reading: new Map(), urgent: null } }));
  assert.doesNotMatch(plain, /ug-/, 'no urgent fix: nothing of the mark');
});
