// Fresh data on every action, one read path, a run order the page can number from, Find at every depth, a child outcome's own question,
// and command blocks. Pure parts by import, the controllers over the fake engine (tests/fe-env.mjs).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeFresh, withParents, runOrder, findTickets, pathTo } from '../web/model/tickets.js';
import { outcomes } from '../web/model/outcomes.js';
import { askShown, splitCommands } from '../web/model/questions.js';
import { cardHtml } from '../web/card/view.js';
import { qCommand, questionHeadHtml } from '../web/views/question.js';
import { S, drawWaiting, resetDraw } from '../web/core/store.js';
import { viewModel } from '../web/core/vm.js';
import { freshen, chase, onClickFresh, onHoverFresh, forgetFresh } from '../web/ctl/fresh.js';
import { sendAnswer } from '../web/ctl/answer.js';
import { findTo, findKey, endFindMark } from '../web/ctl/graph.js';
import { graphHtml } from '../web/views/graph-chrome.js';
import { load, applyHeld } from '../web/ctl/load.js';
import { applyRoute } from '../web/ctl/nav.js';
import { makeEnv, engineRoutes, Qe } from './fe-env.mjs';
import { cardModel, ctx, resetCtx } from './helpers/ctx.mjs';
import { ticketRow } from './helpers/rows.mjs';

const T = (id, parent, stage, extra = {}) => ticketRow(id, parent, stage, { lane: 'l', ...extra });
const wait = ms => new Promise(r => setTimeout(r, ms));
afterEach(() => wait(20));

test('a stale list plus one fresh read of a ticket shows the fresh stage in the card and in the tip, from the same object', () => {
  resetCtx(); ctx.asking = new Set();
  const stale = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('k', 'P', 'waiting', { line: 1 })];
  const fresh = mergeFresh(stale, { k: { id: 'k', stage: 'done', updated: 9, entries: [] } });
  assert.equal(fresh.find(t => t.id === 'k').stage, 'done'); assert.equal(stale.find(t => t.id === 'k').stage, 'waiting', 'the old list is not changed');
  const by = Object.fromEntries(outcomes(fresh, { now: 5 }).map(o => [o.id, o])), m = cardModel(by.P, by), h = cardHtml(m);
  assert.equal(m.lines[0].cells[0].c, 'd');
  assert.match(h, /<a class="c d[^"]*"[^>]*data-tk="k"[^>]*>[\s\S]*?<b class="w d">Done<\/b>/, 'the cell and its tip say the same state');
  assert.equal(mergeFresh(stale, { k: { id: 'k', error: 'x' } }).find(t => t.id === 'k').stage, 'waiting', 'a failed read keeps what was there');
  resetCtx();
});

test('a read of one ticket also reads its parents, so the card above it changes too', () => {
  const ts = [T('P', null, 'ready'), T('C', 'P', 'ready'), T('k', 'C', 'ready')];
  assert.deepEqual(withParents(['k'], ts).sort(), ['C', 'P', 'k']);
});

// ---- The action path, over the fake engine -------------------------------------------------------------------------------------
const base = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'ready', { body: 'Done when\n- x\n' }), T('k', 'C', 'waiting', { line: 1 })];
async function page(extra = {}, hash = '#/graph', tickets = base) {
  await wait(20);
  const env = makeEnv(engineRoutes({ tickets, details: { k: { id: 'k', stage: 'waiting', entries: [Qe(1)] } }, questions: [{ ticket: 'k', round: 1, at: 1, text: 'Which?' }], extra }));
  env.loc.hash = hash; applyRoute(); await load(); env.frame(); resetDraw(); forgetFresh();
  return env;
}
const reads = (env, from = 0) => env.calls.slice(from).filter(c => c.method === 'GET').map(c => c.path);

test('freshen reads the ticket, its parents and the open questions at once, merges them into the one list and redraws only on a change', async () => {
  const env = await page({ 'GET tickets/k': { id: 'k', parent: 'C', stage: 'done', updated: 9, entries: [] }, 'GET questions?state=open&limit=1000': [] });
  const at = env.calls.length;
  assert.equal(await freshen(['k']), true, 'the stage moved: a change');
  assert.deepEqual(reads(env, at).sort(), ['questions?state=open&limit=1000', 'tickets/C', 'tickets/P', 'tickets/k']);
  assert.equal(S.tickets.find(t => t.id === 'k').stage, 'done'); assert.equal(S.tv.find(t => t.id === 'k').stage, 'done', 'derived again');
  assert.equal(S.asking.size, 0); assert.equal(drawWaiting(), 'all', 'one draw asked for');
  resetDraw();
  const at2 = env.calls.length;
  assert.equal(await freshen(['k']), false); assert.equal(env.calls.length, at2, 'a second read of the same ids within the window shares the first');
  assert.equal(await freshen(['k'], { force: true }), false, 'nothing changed'); assert.equal(drawWaiting(), null, 'nothing changed: nothing is drawn');
});

test('a fresh read with no place in line takes the old place away', () => {
  const [t] = mergeFresh([{ id: 'k', stage: 'ready', hereLine: { job: 'review', place: 3 }, blockedBy: ['x'] }], { k: { id: 'k', stage: 'ready', entries: [] } });
  assert.deepEqual(t, { id: 'k', stage: 'ready' });
});

test('a question stays on screen when the full read held an older row of its ticket and other rows arrive', async () => {
  const old = base.map(t => (t.id === 'k' ? { ...t, stage: 'running', updated: 5 } : t)), stage = () => S.tickets.find(t => t.id === 'k').stage;
  await page({ 'GET version': { version: '1.0.0', api: '99.0.0' }, 'GET tickets/k': { id: 'k', parent: 'C', stage: 'waiting', updated: 9, entries: [Qe(1)] } }, '#/', old);
  S.engine = { version: '1.0.0', api: '99.0.0' }; await load(); // the held board is whole, with the older row
  assert.equal(await freshen(['k'], { force: true }), true); assert.equal(stage(), 'waiting');
  for (const updated of [20, 21]) { // each row rebuilds the page from the held board
    applyHeld({ ...base.find(t => t.id === 'P'), updated }); await wait(400);
    assert.equal(stage(), 'waiting', 'the older row does not come back');
  }
  applyHeld({ ...old.find(t => t.id === 'k'), stage: 'done', updated: 30 }); await wait(400);
  await freshen(['k'], { force: true }); applyHeld({ ...base.find(t => t.id === 'P'), updated: 31 }); await wait(400);
  assert.equal(stage(), 'done', 'an older read of the ticket never replaces a newer row');
});

test('a click on a cell, a child row or a link reads its ticket; a hover that rests on a cell reads it too', async () => {
  const env = await page();
  let at = env.calls.length;
  const el = { tk: { dataset: { tk: 'k' } } };
  await onClickFresh({ target: { closest: sel => (sel === '[data-tk]' ? el.tk : null) } });
  assert.ok(reads(env, at).includes('tickets/k'), 'the clicked cell');
  at = env.calls.length;
  await onClickFresh({ target: { closest: sel => (sel.startsWith('a[href') ? {} : null) } });
  assert.ok(reads(env, at).includes('questions?state=open&limit=1000'), 'a link with no ticket reads the open questions and the page\'s own ids');
  at = env.calls.length;
  await onClickFresh({ target: { closest: () => null } });
  assert.equal(env.calls.length, at, 'a click on nothing reads nothing');
  onHoverFresh({ target: { closest: sel => (sel === '.oc-tk[data-tk], .oc-kid[data-kid-id]' || sel === '[data-kid-id]' ? { dataset: { kidId: 'C' } } : null) } });
  await wait(200);
  assert.ok(reads(env, at).includes('tickets/C'), 'the hovered child row, after the hover rests');
});

test('Send answer reads the ticket again until its stage moves off Needs you', async () => {
  let n = 0;
  const env = await page();
  n = 0; // the engine reads the answer on its third read: the ticket is done and the question closed
  Object.assign(env.routes, { 'POST tickets/k/answer': { ok: true }, 'GET tickets/k': () => ({ id: 'k', parent: 'C', stage: ++n > 2 ? 'done' : 'waiting', entries: n > 2 ? [] : [Qe(1)] }),
    'GET questions?state=open&limit=1000': () => (n > 2 ? [] : [{ ticket: 'k', round: 1, at: 1, text: 'Which?' }]) });
  await sendAnswer('k', { round: 1 }, { choice: 'Yes' }, 'Yes');
  const waits = [];
  await chase('k', { done: () => S.tv?.find(t => t.id === 'k')?.stage !== 'waiting', wait: async ms => { waits.push(ms); } });
  assert.equal(S.tv.find(t => t.id === 'k').stage, 'done');
  assert.ok(waits.length < 10, 'it stops once the stage moved');
  assert.ok(reads(env).filter(p => p === 'tickets/k').length >= 3);
});

test('the run order: the engine list heads the line; then rank within a lane, unique, a blocked ticket after its blocker', async () => {
  const ts = [T('a', 'P', 'ready', { rank: 5 }), T('b', 'P', 'ready', { rank: 9 }), T('c', 'P', 'ready', { rank: 9, blockers: ['a'] }), T('d', 'P', 'done'), T('x', 'Q', 'ready', { lane: 'm', rank: 1 })];
  assert.deepEqual(runOrder(ts, []), { b: 1, a: 2, c: 3, x: 1 });
  assert.deepEqual(runOrder(ts, [{ id: 'a' }, { ticket: 'b' }]), { a: 1, b: 2, c: 3, x: 1 });
  await page();
  assert.deepEqual(viewModel().place, runOrder(S.tv, S.next), 'the cards number from the run order');
});

test('Find searches every ticket and outcome at every depth, by number, prefixed id and title words', () => {
  const ts = [T('OSS-11', null, 'ready', { title: 'Run the sample check again' }), T('OSS-12', 'OSS-11', 'ready', { title: 'Fix Gamma notes' }), T('OSS-13', 'OSS-12', 'waiting', { title: 'Gamma re-check list picks' }), T('OSS-9', 'OSS-13', 'ready', { title: 'two levels down' })];
  for (const q of ['13', 'OSS-13', 'oss-13', 'gamma picks', 're-check']) assert.ok(findTickets(ts, q).some(h => h.key === 'OSS-13'), q);
  assert.equal(findTickets(ts, '13')[0].key, 'OSS-13', 'the exact number comes first');
  assert.ok(findTickets(ts, 'two levels').some(h => h.key === 'OSS-9'), 'a ticket two levels under the top');
  assert.deepEqual(pathTo(ts, 'OSS-9'), ['OSS-11', 'OSS-12', 'OSS-13', 'OSS-9']);
  assert.deepEqual(findTickets(ts, 'nothing here'), []);
});

test('Find puts the likely ticket first: open before finished, the open work stream before others, then newest', () => {
  const lanes = { lanes: [{ id: 'of' }, { id: 'nm', catchAll: true }] };
  const ts = [T('OSS-8', null, 'done', { title: 'Slot count', lane: 'nm' }), T('OSS-2', null, 'done', { title: 'Slot words', lane: 'of' }),
    T('OSS-7', null, 'ready', { title: 'Slot bar', lane: 'nm' }), T('OSS-4', 'OSS-9', 'running', { title: 'Slot meter', lane: 'nm' }),
    T('OSS-9', null, 'ready', { title: 'Graph', lane: 'of' }), T('OSS-5', null, 'stopped', { title: 'Slot fail', lane: 'of' })];
  assert.deepEqual(findTickets(ts, 'slot', Infinity, { ws: 'of', lanes }).map(h => h.key), ['OSS-5', 'OSS-4', 'OSS-7', 'OSS-2', 'OSS-8'], 'open, then this stream (by its top outcome), then newest');
  assert.deepEqual(findTickets(ts, 'slot').map(h => h.key), ['OSS-7', 'OSS-5', 'OSS-4', 'OSS-8', 'OSS-2'], 'no stream: open first, then newest');
  assert.equal(findTickets(ts, 'oss-2', Infinity, { ws: 'of', lanes })[0].key, 'OSS-2', 'an exact id still comes first');
});

test('the find box says what it finds, shows each result\'s state, and says how many more match', () => {
  const hits = Array.from({ length: 9 }, (_, i) => ({ key: `OSS-${i}`, title: `Slot ${i}`, stage: ['done', 'running', 'waiting'][i % 3] }));
  const html = graphHtml({ nodes: [], streams: [] }, { search: 'slot', hits });
  assert.match(html, /placeholder="Find a ticket or outcome"/);
  assert.equal((html.match(/data-act="gfly:/g) ?? []).length, 6, 'six rows');
  assert.match(html, /<i class="c d" role="img" aria-label="Done"><\/i><span class="gfind-b"><span class="gfind-t">Slot 0<\/span><span class="gfind-m">OSS-0<\/span>/, 'the state is its cell; the words are for screen readers only');
  assert.match(html, /class="c r"[^>]*aria-label="Running"/); assert.match(html, /class="c q"[^>]*aria-label="Needs you"/);
  assert.doesNotMatch(html.replace(/aria-label="[^"]*"/g, ''), /Done|Running|Needs you|Not started/, 'no state word shows');
  assert.match(html, /3 more match/);
  assert.match(graphHtml({ nodes: [], streams: [] }, { search: 'zz', hits: [] }), /No ticket or outcome by that name/);
  assert.doesNotMatch(graphHtml({ nodes: [], streams: [] }, { search: 'slot', hits: hits.slice(0, 6) }), /more match/);
  assert.match(graphHtml({ nodes: [], streams: [] }, { search: 'slot', hits, findAt: 2 }), /data-act="gfly:OSS-2" class="on"/, 'the arrow keys move the highlight');
});

test('Find on the page lists a ticket that is not a card; picking it opens its outcome on the Tickets tab and rings its row', async () => {
  const env = await page();
  S.gfind = 'k'; S.tfilter = 'done';
  assert.ok(viewModel().hits.some(h => h.key === 'k'), 'a ticket under a child outcome is found');
  findTo('k');
  assert.equal(S.gfind, null, 'the box closes');
  assert.equal(S.r.ticket, 'C', 'the outcome that lists it opens'); assert.match(env.loc.hash, /\/C$/);
  assert.equal(S.gtab, 'tickets'); assert.equal(S.tfilter, 'all', 'on the Tickets tab, with every row shown');
  assert.equal(viewModel().overlay, null, 'no question box opens beside the card');
  assert.equal(S.findMark, 'k', 'the ring marks it');
  findTo('C');
  assert.equal(S.r.ticket, null, 'an outcome opens no pane: its card is flown to and ringed'); assert.equal(S.findMark, 'C');
  endFindMark();
  assert.equal(S.findMark, null, 'the next click ends the ring');
});

test('Find: a row says the whole title, then the id, its outcome, its work stream and its priority', () => {
  const lanes = { lanes: [{ id: 'outcome-factory' }, { id: 'rest', catchAll: true }] };
  const ts = [T('OSS-1', null, 'ready', { title: 'Search finds tickets', lane: 'outcome-factory' }), T('OSS-2', 'OSS-1', 'waiting', { title: 'Rows show the whole title', priority: 2 }),
    T('OSS-3', null, 'ready', { title: 'Rows elsewhere', lane: 'other' })];
  const [h] = findTickets(ts, 'OSS-2', 8, { ws: 'rest', lanes });
  assert.deepEqual([h.out, h.ws, h.priority], ['Search finds tickets', 'outcome-factory', 'High']);
  assert.deepEqual(findTickets(ts, 'OSS-3', 8, { lanes }).map(x => [x.out, x.ws, x.priority]), [[null, 'rest', null]], 'a top outcome has no outcome above it; no priority says nothing');
  const html = graphHtml({ nodes: [], streams: [] }, { search: 'oss-2', hits: [h] });
  assert.match(html, /<span class="gfind-t">Rows show the whole title<\/span><span class="gfind-m">OSS-2 · Search finds tickets · Outcome Factory · High<\/span>/);
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8'), rule = css.match(/\.gfind-r \.gfind-t \{[^}]*\}/)[0];
  assert.doesNotMatch(rule, /ellipsis|nowrap/, 'the title wraps, never cut off');
});

test('Find: Enter on a ticket in another work stream opens that stream and the ticket\'s outcome', async () => {
  const ts = [T('A', null, 'ready', { job: 'outcome', lane: 'w', body: 'Done when\n- a\n' }), T('a1', 'A', 'ready', { title: 'here' }),
    T('B', null, 'ready', { job: 'outcome', lane: 'v', body: 'Done when\n- b\n' }), T('b1', 'B', 'ready', { title: 'there' })];
  const env = await page({ 'GET lanes': { lanes: [{ id: 'w', mode: 'live', slots: 1 }, { id: 'v', mode: 'live', slots: 1 }] } }, '#/graph/@w', ts);
  S.gfind = 'b1';
  findKey({ key: 'Enter', target: { id: 'g-find' }, preventDefault() {} });
  assert.equal(S.r.ws, 'v', 'the other stream opens'); assert.equal(S.r.ticket, 'B'); assert.equal(S.findMark, 'b1');
  assert.ok(viewModel().graph.nodes.some(n => n.key === 'B'), 'its outcome\'s card is on the graph');
  S.gfind = 'a1';
  findKey({ key: 'Enter', target: { id: 'g-find' }, preventDefault() {} });
  assert.equal(S.r.ws, 'w'); assert.equal(S.r.ticket, 'A'); assert.match(env.loc.hash, /@w\/~\/A$/);
  S.gfind = 'a1'; S.r = { ...S.r, ticket: null };
  findKey({ key: 'Enter', target: { id: 'g-find' }, preventDefault() {} });
  assert.equal(S.r.ws, 'w', 'a ticket in the stream on screen keeps the stream'); assert.equal(S.r.ticket, 'A');
});

test('Find: Up and Down move the highlight through the results, Enter picks it, and typing starts it on the first again', async () => {
  await page({}, '#/graph', [...base, T('k2', 'C', 'ready'), T('k3', 'C', 'ready')]);
  S.gfind = 'k';
  const keys = viewModel().hits.map(h => h.key);
  assert.ok(keys.length >= 3, 'three results');
  const press = key => { const e = { key, target: { id: 'g-find' }, preventDefault() { this.prevented = true; } }; findKey(e); return e; };
  assert.ok(press('ArrowDown').prevented); press('ArrowDown');
  assert.equal(S.gfindAt, 2);
  press('ArrowUp'); assert.equal(S.gfindAt, 1);
  press('ArrowUp'); press('ArrowUp'); assert.equal(S.gfindAt, 0, 'never above the first');
  for (let i = 0; i < 20; i++) press('ArrowDown');
  assert.equal(S.gfindAt, Math.min(keys.length, 6) - 1, 'never below the last row shown');
  press('ArrowUp');
  press('Enter');
  assert.equal(S.gfind, null); assert.equal(S.findMark, keys[keys.length - 2], 'Enter picks the highlighted result, not the first');
  assert.equal(S.r.ticket, 'C', 'and opens the outcome that lists it');
  S.gfind = 'k'; S.gfindAt = 2;
  findKey({ key: 'x', target: { id: 'other' }, preventDefault() {} });
  assert.equal(S.gfindAt, 2, 'keys in other fields do nothing');
});

test('Find: picking a result Hide done hides still shows its card', async () => {
  await page({}, '#/graph', [...base, T('D', null, 'done', { body: 'Done when\n- a\n', updated: 1 }), T('z', 'D', 'done', { line: 1 })]);
  S.hideDone = { '': true };
  assert.ok(!viewModel().graph.nodes.some(n => n.key === 'D'), 'Hide done hides the done outcome');
  findTo('z');
  assert.ok(viewModel().graph.nodes.some(n => n.key === 'D'), 'its card shows after the pick');
  assert.equal(S.findMark, 'z');
});

test('a child outcome\'s own question opens beside the card that holds it, and a named ticket shows its question before the oldest', async () => {
  await page({}, '#/graph/~/C');
  const o = viewModel().overlay;
  assert.ok(o, 'the child outcome is not a card, yet its question opens');
  assert.equal(o.n.key, 'C'); assert.equal(o.a.t.id, 'k');
  assert.ok(o.n.id.endsWith('P'), 'beside the card that holds it');
  const line = [{ t: { id: 'a' }, q: { round: 1 } }, { t: { id: 'b' }, q: { round: 1 } }];
  assert.equal(askShown(line, { first: 'b' }).t.id, 'b'); assert.equal(askShown(line, {}).t.id, 'a'); assert.equal(askShown(line, { first: 'zz' }).t.id, 'a');
});

test('a command in a question is its own copyable block, one per command; the title keeps the sentence', () => {
  const text = 'Run this one line and approve the npm prompt: npm dist-tag rm @x/trash-panda next && npm dist-tag rm @x/trash-panda placeholder';
  const r = splitCommands(text);
  assert.deepEqual(r.commands, ['npm dist-tag rm @x/trash-panda next', 'npm dist-tag rm @x/trash-panda placeholder']);
  assert.equal(r.plain, 'Run this one line and approve the npm prompt');
  assert.deepEqual(splitCommands('Check it. Run: a; b').commands, ['a', 'b']);
  const t = splitCommands('Then `git pull` and `npm test`.'); assert.deepEqual(t.commands, ['git pull', 'npm test']); assert.equal(t.plain, 'Then and.');
  assert.deepEqual(splitCommands('x', { body: { commands: ['one', 'two'] } }).commands, ['one', 'two']);
  assert.deepEqual(splitCommands('x', { body: { command: 'a && b' } }).commands, ['a && b'], 'the engine command is one block, copied exactly');
  assert.deepEqual(splitCommands('No command here.').commands, []);
  const h = questionHeadHtml({ t: { id: 'T' }, q: { body: { text } } });
  assert.equal((h.match(/class="qcmd"/g) ?? []).length, 2); assert.equal((h.match(/data-act="gcopy"/g) ?? []).length, 2);
  assert.match(h, /<code>npm dist-tag rm @x\/trash-panda next<\/code>/); assert.doesNotMatch(h.match(/<h1[^>]*>[\s\S]*?<\/h1>/)[0], /dist-tag/, 'the title holds no command');
  assert.equal(qCommand({ body: { text: 'Nothing to run.' } }), '');
});

test('the question box fits its pane: boxes shrink, long text wraps, footer buttons wrap', () => {
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.match(css, /\.dq, \.qbody, \.qbody > \*, \.dq > \* \{ min-width:0; max-width:100% \}/); assert.match(css, /\.qft, \.qsubmit \{ flex-wrap:wrap/);
  assert.match(css, /\.qcmd \.qcode \{ flex:1; min-width:0;[^}]*overflow-wrap:anywhere/);
});

test('with no catch-all, a card in no work stream is on no graph', async () => {
  const { splitStreams } = await import('../web/model/graph-data.js');
  const lanes = { lanes: [{ id: 'a', values: ['x'], slots: 1, used: 0 }, { id: 'b', values: [], slots: 1, used: 0 }] };
  const node = (id, lane) => ({ id, key: id, lane, title: id, stage: 'open', asks: 0, order: null });
  const nodes = [node('one', 'a'), node('two', 'b'), node('lost', null)];
  const shown = ws => splitStreams(nodes, [{ source: 'lost', target: 'two', kind: 'blocks' }], lanes, ws).nodes.map(n => n.id);
  assert.deepEqual(shown('b'), ['__start', 'two']);
  assert.deepEqual(shown(null), ['one', 'two']);
});
