// The views live in web/views/*.js. These tests pin that every view draws the same HTML for the same input, and takes the
// outcome map and the clock from its options. Which modules a view may import is tests/layers.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { same } from './helpers/same.mjs';
import { railHtml } from '../web/views/rail.js';
import { headHtml, overviewHtml, ticketsHtml, needsSummary, goalText, relatedTo } from '../web/views/outcome.js';
import { sheetHtml, ticketModalHtml, ticketPageHtml, ciHtml, ciState, checkState } from '../web/views/sheet.js';
import { needsHtml, askNodeHtml, qMedia, multiPickHtml, choiceCardsHtml, questionHeadHtml, answerFooterHtml, choicesHtml, qHead, qBrief, qLines, qCommand } from '../web/views/question.js';
import { newHtml } from '../web/views/new.js';
import { graphHtml } from '../web/views/graph-chrome.js';
import { helpHtml } from '../web/views/help.js';
import { machineMenuHtml, tabsHtml, settingsBarHtml, liveHtml, missingHtml, tooOldHtml, pausedHtml, loadingHtml, noOutcomesHtml } from '../web/views/status.js';
import { outcomeSeg, stageCell } from '../web/views/shared.js';
import { cells } from '../web/ui/cells.js';
import { isMoving, asksOf, deepKids } from '../web/model/tree.js';
import { outcomes } from '../web/model/outcomes.js';
import { ticketRow } from './helpers/rows.mjs';


const now = Date.UTC(2026, 5, 15, 12), H = 36e5;
const T = (id, stage, more = {}) => ticketRow(id, undefined, stage, { title: `Ticket ${id} about alpha beta shipping`, rank: 0, updated: now - H, blockers: [], job: 'build', ...more });
const body = '## Goal\nShip the alpha beta thing.\n\n## Done when\n- alpha beta shipping works (ABC-3)\n- **Label** · second gamma delta line (now 4)\n';
const tickets = [
  T('P', 'ready', { body }), T('ABC-3', 'done', { parent: 'P', repo: 'r1' }), T('ABC-4', 'waiting', { parent: 'P', repo: 'r2', blockers: ['ABC-5'] }),
  T('ABC-5', 'running', { parent: 'P', lane: 'main' }), T('ABC-6', 'held', { parent: 'P', blockers: ['ABC-4'] }), T('ABC-7', 'stopped', { parent: 'P' }),
  T('Q', 'ready', { body: '## Kept true when\n- stays true\n' }), T('Q-1', 'done', { parent: 'Q' }),
  T('R', 'ready', { parent: 'M' }), T('R-1', 'done', { parent: 'R' }), T('R-2', 'waiting', { parent: 'R' }), T('M', 'ready', { body: '## Done when\n- children done\n' }),
];
const runs = [{ ticket: 'ABC-5', state: 'running', started: now - 3e5, job: 'build' }, { ticket: 'ABC-3', state: 'done', started: now - 9e5, ended: now - 6e5 }];
const outs = outcomes(tickets, { now, runs, avgMs: 6e5 });
const choices = [{ label: 'Blue', description: 'cool' }, 'Red', 'None of these'];
const entries = [
  { kind: 'question', round: 1, at: now - 6e4, body: { text: 'Blue or red?', choices } }, { kind: 'answer', round: 1, at: now - 3e4, body: { text: 'Blue' } },
  { kind: 'question', round: 2, at: now - 1e4, body: { text: 'Pick several?', multi: true, command: 'ls', choices: [{ label: 'One', url: 'http://x' }, 'Two'] } },
  { kind: 'proof', body: { step: 2, turns: 3, durationMs: 5000 } },
];
const d = { id: 'ABC-4', title: 'Four', lane: 'main', stage: 'waiting', entries, blockers: ['ABC-5'], runs: [{ state: 'failed', started: now - 1e6, ended: now - 9e5 }], body: '# Brief', updated: now - 5e4 };
const ctx = { byId: Object.fromEntries(tickets.map(t => [t.id, t])) };
const ci = { pr: 28, url: 'http://pr', merge: 'DIRTY', checks: [{ name: 'a', status: 'completed', conclusion: 'failure' }, { name: 'b', status: 'in_progress' }] };
const asks = outs.flatMap(o => o.asks.map(t => ({ t, q: { round: 2, body: entries[2].body }, at: now - 1e5, outcome: o })));
const detail = { 'ABC-4': d };
const gdata = { nodes: [{ id: 'o1', key: 'P', kind: 'outcome', title: 'Out', asks: 1, askId: 'ABC-4', live: [] }, { id: 't1', key: 'ABC-4', kind: 'ticket', title: 'T', stage: 'waiting', outcome: 'P' }], links: [], columns: [], streams: [{ id: 'a', n: 2, asks: 1 }, { id: 'b', n: 3 }] };
const intake = [{ role: 'user', parts: [{ type: 'text', text: 'build it' }] }, { role: 'assistant', parts: [{ type: 'tool-askQuestion', toolCallId: 'c1', input: { question: 'Which?', choices: ['a', 'b'] } }] }];

const byOut = Object.fromEntries(outs.map(o => [o.id, o]));
// Each entry draws one view; the whole list is drawn twice and compared.
const draws = {
  railHtml: () => [railHtml(outs, 'P', { tab: 'tickets', byOut }), railHtml(null, null), railHtml(outs, 'Q', { q: 'Ticket', showDone: true, app: true, byOut })],
  headHtml: () => outs.flatMap(o => [headHtml(o, 'overview', 2, { now, byOut }), headHtml(o, 'needs', 2, { side: true, now, byOut })]),
  overviewHtml: () => outs.flatMap(o => [overviewHtml(o, { detail, runs, now, seen: now - 1e7, byOut }), overviewHtml(o, { now, side: true, byOut })]),
  ticketsHtml: () => outs.flatMap(o => ['all', 'needs', 'done'].map(f => ticketsHtml(o, { sel: 'ABC-4', filter: f, runs, now }))),
  needsSummary: () => outs.map(o => JSON.stringify(needsSummary(o, detail, now))),
  sheetHtml: () => [sheetHtml(d, { now, ctx, ci }), sheetHtml(d, { now, ctx, wide: true, redo: { round: 1 } }), sheetHtml(null, { now }), ticketModalHtml('x'), ticketPageHtml(d, { id: 'ABC-4', t: tickets[2], now, ctx })],
  ci: () => [ciHtml(ci), ciState(ci), checkState({ status: 'queued' })],
  needsHtml: () => [needsHtml(asks, { sel: 'ABC-4', detail, pick: ['A'], now }), needsHtml(asks, { sel: 'R-2', detail, rail: false, now }), needsHtml([], { sel: 'x', detail: {}, now })],
  question: () => [askNodeHtml(asks[0], { pick: ['A'], pos: { n: 1, of: 2 } }), qMedia(asks[0].q), multiPickHtml(entries[2], 'X', ['A']), choiceCardsHtml(choices, 'Blue'),
    questionHeadHtml(asks[0], { link: true }), answerFooterHtml(asks[0], { full: true }), choicesHtml(entries[0], 'X', { page: true }), qHead('x'), qBrief('y'), qLines('z'), qCommand({ body: { command: 'a<b' } })],
  newHtml: () => [newHtml({ title: 't', lines: ['a'], plan: [{ text: 'p', after: ['x'] }] }, { msgs: intake, busy: true }), newHtml({ title: '', lines: [''], plan: [] }, { planner: false })],
  graphHtml: () => [graphHtml(gdata, { deps: true, sel: 'ABC-4', ws: 'a' }), graphHtml(gdata, {})],
  help: () => [helpHtml(), helpHtml({ app: true })],
  status: () => [machineMenuHtml({ name: 'Mac', open: true }), tabsHtml('needs', 1, {}), settingsBarHtml('#/x'), liveHtml('live', 3), missingHtml(['a']), tooOldHtml('x', null), pausedHtml({ error: 'e' }), loadingHtml(), noOutcomesHtml()],
  helpers: () => [goalText(body), JSON.stringify(relatedTo('alpha beta shipping', tickets).map(t => t.id)), JSON.stringify(outs.map(o => [outcomeSeg(o, { byOut }), isMoving(o, { byOut }), asksOf(o, { byOut }).length, deepKids(o, { byOut }).length])), cells('drxpnq', 3), stageCell(tickets[2], true)],
};

for (const [name, draw] of Object.entries(draws)) {
  test(`${name}: the same input draws the same HTML twice`, () => {
    const first = draw(), second = draw();
    assert.ok(first.length > 0 && first.every(h => typeof h === 'string' && h.length > 0 || h === ''), 'draws strings');
    assert.deepEqual(second, first);
  });
}

test('a view takes the outcome map and the clock from its options, not from the page or a module variable', () => {
  // The rail's card links carry the tab it is given; no earlier call can change it.
  assert.match(railHtml(outs, null, { tab: 'tickets' }), /href="#\/outcomes\/P\/tickets"/);
  assert.match(railHtml(outs, null, { tab: 'overview' }), /href="#\/outcomes\/P"/);
  // headHtml's "Done about" is an empty span of the time left; the page's ticker says the clock time (tests/time.test.mjs).
  const live = outs.find(o => o.id === 'P');
  assert.notEqual(live.left, null);
  same(headHtml(live, 'overview', 0, { now }), headHtml(live, 'overview', 0, { now: now + 864e5 * 3 }));
  assert.match(headHtml(live, 'overview', 0, { now }), /Done about <span class="tm" data-since="\d+" data-mode="eta"><\/span>/);
});

// The answer box keeps add, mic and voice note together at the left, before the question pager and the pick tools, as the
// approved design draws it.
test('answer footer: add, mic and voice note sit before the pager and the pick tools', () => {
  const a = { t: { id: 'T-9' }, q: { body: { text: 'Pick several?', multi: true, choices: [{ label: 'One' }, { label: 'Two' }] } } };
  const html = answerFooterHtml(a, { note: true, pos: { n: 22, of: 53 }, mic: { state: 'idle' }, attach: { voice: true } });
  const at = s => { const i = html.indexOf(s); assert.ok(i >= 0, `${s} is drawn`); return i; };
  const add = at('data-act="attmenu:T-9"'), mic = at('data-act="dictate:'), voice = at('data-act="voice:T-9"');
  const pager = at('class="qnav"'), all = at('data-act="mall:T-9:all"');
  assert.ok(add < mic && mic < voice, 'add, then mic, then voice note');
  assert.ok(voice < pager, 'the voice note comes before the pager');
  assert.ok(voice < all, 'the voice note comes before Select all');
});

test('the live pill says a cut ticket list in plain words, and an offline state still wins', () => {
  assert.match(liveHtml('live', null, null, null, true), /first 20,000 tickets/);
  assert.doesNotMatch(liveHtml('live', null, null, null, false), /20,000/);
  assert.doesNotMatch(liveHtml('offline', 0, null, null, true), /20,000/);
});
