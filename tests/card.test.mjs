process.env.TZ = 'America/New_York'; // the reader's own zone in these tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomes as engineOutcomes } from '../web/model/outcomes.js';
import { readFileSync } from 'node:fs';
import { createScribble } from '../web/card/scribble.js';
import { cardHtml } from '../web/card/view.js';
import { timeText } from '../web/ui/time.js';
import { cardModel, ctx, resetCtx } from './helpers/ctx.mjs';
import { ticketRow as T } from './helpers/rows.mjs';

// A ticket the fixture calls running has an engine run going, unless the test passes its own runs.
const outcomes = (ts, o = {}) => engineOutcomes(ts, { runs: ts.filter(t => t.stage === 'running').map(t => ({ ticket: t.id, state: 'running' })), ...o });
const tickets = [
  T('P', null, 'ready', { body: 'Done when\n- a\n' }),
  T('C1', 'P', 'running', { body: 'Done when\n- x\n- y\n' }), T('C2', 'P', 'ready'),
  T('k1', 'C1', 'running', { line: 2, now: { label: 'Running the checks' } }), T('k2', 'C1', 'waiting', { line: 1 }), T('k3', 'C1', 'done'),
  T('k4', 'C2', 'stopped'),
];

test('an outcome that holds outcomes shows child rows with rolled-up state', () => {
  const outs = outcomes(tickets), by = Object.fromEntries(outs.map(o => [o.id, o]));
  const m = cardModel(by.P, by);
  assert.equal(m.kids.length, 2);
  assert.deepEqual(m.kids.map(k => [k.id, k.run, k.q, k.x]), [['C1', 1, 1, false], ['C2', 0, 0, true]]);
  assert.equal(m.asks, 1);
});

test('a ticket sits under the line it serves; the rest under "Not tied to a line"', () => {
  const outs = outcomes(tickets), by = Object.fromEntries(outs.map(o => [o.id, o]));
  const m = cardModel(by.C1, by, { place: {} });
  assert.deepEqual(m.lines.map(l => l.cells.map(c => c.id)), [['k2'], ['k1'], ['k3']]);
  assert.equal(m.lines[1].cells[0].now, 'Running the checks');
  assert.match(cardHtml(m), /Not tied to a line/);
});

test('a card has no pause control of its own (pause is one control for the whole workstream graph); a signed outcome shows its sign, never a Paused badge', () => {
  const by = Object.fromEntries(outcomes([T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('k', 'P', 'ready')], { now: 5 }).map(o => [o.id, o]));
  assert.doesNotMatch(cardHtml(cardModel(by.P, by)), /opause|>Pause</);
  const held = Object.fromEntries(outcomes([T('P', null, 'ready', { body: 'Done when\n- a\n', signed: true, paused: true }), T('k', 'P', 'ready')], { now: 5 }).map(o => [o.id, o]));
  const h = cardHtml(cardModel(held.P, held));
  assert.match(h, /class="oc signed[^"]*"/); assert.match(h, /data-act="opause:P:off"/);
  assert.doesNotMatch(h, />Paused</);
});

test('a child row whose own review is running says so, and its question mark still shows', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'running', { body: 'Done when\n- x\n', now: { label: 'Judging the done-when lines' } }), T('k', 'C', 'done')];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const html = cardHtml(cardModel(by.P, by));
  assert.match(html, /oc-kid[^>]*data-kid-id="C"[\s\S]*?<canvas class="oc-anim kq rv"/); assert.doesNotMatch(html, />Reviewing</); // the loop alone
});

test('the question badge opens its own card, and a row\'s Q chip opens the card that holds the row', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'running', { body: 'Done when\n- x\n' }), T('k', 'C', 'waiting'), T('j', 'P', 'waiting')];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const html = cardHtml(cardModel(by.P, by));
  assert.match(html, /oc-badge you"[^>]*data-kid-id="P"/);
  assert.match(html, /class="kq qn" data-ask-node="C"/);
});

test('hovering the review badge shows each review running now, with its live step', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'ready', { body: 'Done when\n- x\n' }), T('D', 'C', 'running', { title: 'Mission review', body: 'Done when\n- y\n', now: { act: 'Reading the merged pull requests', label: 'Judging the done-when lines' } }), T('k', 'D', 'done')];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const html = cardHtml(cardModel(by.P, by));
  const tips = html.match(/<div class="oc-tips"[\s\S]*?<\/div>/)?.[0] ?? '';
  assert.doesNotMatch(tips, /Mission review|D <b/); // just the status line
  assert.doesNotMatch(tips, /Reading the merged pull requests/, 'the agent\'s raw action is never shown');
  assert.match(tips, /Judging the done-when lines/);
  assert.match(tips, /data-all="[^"]*Judging the done-when lines/);
});

test('a compound outcome shows the review badge while any outcome under it, at any depth, is in review', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'ready', { body: 'Done when\n- x\n' }), T('D', 'C', 'running', { body: 'Done when\n- y\n', now: { label: 'Judging the done-when lines' } }), T('k', 'D', 'done')];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  assert.match(cardHtml(cardModel(by.P, by)), /oc-badge rev[^>]*>[\s\S]*?<span>Judging the done-when lines</); assert.doesNotMatch(cardHtml(cardModel(by.P, by)), /in review/); // the line itself, never a count
  assert.match(cardHtml(cardModel(by.P, by)), /oc-kid[^>]*data-kid-id="C"[\s\S]*?kq rv/);
});

test('a pull request shows its number, its checks word and each failing check as a link', async () => {
  const { ciHtml } = await import('../web/views/sheet.js');
  const html = ciHtml({ pr: 28, url: 'https://github.com/o/r/pull/28', state: 'OPEN', ci: 'fail', checks: [{ name: 'test (22)', status: 'completed', conclusion: 'failure', url: 'https://x/1' }, { name: 'ci', status: 'completed', conclusion: 'success', url: 'https://x/2' }] });
  assert.match(html, /#28/);
  assert.match(html, /Checks failed/);
  assert.match(html, /href="https:\/\/x\/1"[^>]*>test \(22\)</);
  assert.doesNotMatch(html, /x\/2/);
  // The state comes from the checks themselves, never from a stored word: no checks read yet is not a pass.
  assert.match(ciHtml({ pr: 3, ci: 'pass', checks: [{ name: 'ci', status: 'completed', conclusion: 'success' }] }), /Checks pass/);
  assert.match(ciHtml({ pr: 3, ci: 'pass', checks: [] }), /No checks yet/);
});

test('a line shows running, waiting and to-do cells first and folds its done cells into one chip', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- ship it\n' }), ...['a', 'b', 'c', 'd', 'e'].map(i => T(i, 'P', 'done', { line: 1 })), T('r', 'P', 'running', { line: 1 }), T('t', 'P', 'ready', { line: 1 })];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const html = cardHtml(cardModel(by.P, by));
  const row = html.slice(html.indexOf('class="tks"'));
  assert.ok(row.indexOf('c r oc-tk') < row.indexOf('c n oc-tk'), 'running before to-do');
  assert.match(row, /oc-tk more done[^>]*>[^]*?5<span class="oc-all"/);
  assert.doesNotMatch(row.slice(0, row.indexOf('oc-tk more done')), /c d oc-tk/);
});

test('readQuestion gives a headline and at most five short detail lines, however the text was written', async () => {
  const { readQuestion } = await import('../web/model/questions.js');
  const raw = ['The outbound screen stopped this change: new-host (8 lines).', ...Array.from({ length: 9 }, (_, i) => `site/index.html +<link rel="canonical" href="https://example.github.io/${'x'.repeat(200)}${i}">`)].join('\n');
  const r = readQuestion(raw);
  assert.equal(r.head, 'Let this change go out?');
  assert.match(r.why[0], /web address the project never used before/);
  assert.match(r.why[0], /example\.github\.io/);
  assert.equal(r.lines.length, 8);
  assert.ok(r.lines.every(l => l.text.length <= 113));
  const plain = readQuestion('Move this to the Gamma board? '.repeat(3) + 'a'.repeat(30) + '\n' + 'x '.repeat(200) + '\n2\n3\n4\n5\n6\n7\n8');
  assert.equal(plain.lines.length, 5);
  assert.equal(plain.more, 3);
  const one = readQuestion('Should the site use the new domain? It changes every link in the three READMEs and the sitemap, so please say yes or no before the next release goes out.');
  assert.equal(one.head, 'Should the site use the new domain?');
  assert.equal(one.lines.length, 1);
});

test('an outbound-screen question shows the answers and descriptions the engine sends, and adds none of its own', async () => {
  const { options } = await import('../web/model/questions.js');
  const choices = [{ label: 'Send them', description: 'These lines go out in the change as they are.' }, { label: 'Take them out', description: 'The agent deletes these lines from the change and sends it again.' }, { label: 'Stop', description: 'Nothing goes out. This run ends.' }];
  const o = options({ body: { screen: 'k', choices, suggestion: 'Take them out' } });
  assert.deepEqual(o.map(x => [x.label, x.detail]), choices.map(c => [c.label, c.description]));
  assert.equal(o.find(x => x.suggested).label, 'Take them out');
  const old = options({ body: { screen: 'k', choices: [{ label: 'Approve' }, { label: 'Refuse' }], suggestion: 'Refuse' } });
  assert.deepEqual(old.map(x => [x.label, x.detail]), [['Approve', ''], ['Refuse', '']], 'a question stored before shows as stored');
  assert.equal(old.find(x => x.suggested).label, 'Refuse');
});

test('a screen question names the private word when its lines carry it, and says so plainly when they do not', async () => {
  const { readQuestion } = await import('../web/model/questions.js');
  const named = readQuestion('Let this change go out? The outbound screen stopped it: private-words (1 line).\nthe title holds a private word: "Zorblax"');
  assert.match(named.why[0], /private word "Zorblax"/);
  const bare = readQuestion('The outbound screen stopped this change: private-words (1 line).\nthe title holds a private word');
  assert.match(bare.why[0], /did not record which/);
});

test('a suggestion written as a sentence marks the option it describes, and none when it matches no option', async () => {
  const { options } = await import('../web/model/questions.js');
  const o = options({ body: { choices: [{ label: 'Move to the Gamma board and fix runsCheck there' }, { label: 'Disable the two stale workflows in repo-b only' }, { label: 'Cancel' }], suggestion: 'Move it to the Gamma board as: a new ticket. The change: fix runsCheck, add a worker test.' } });
  assert.deepEqual(o.map(x => x.suggested), [true, false, false]);
  assert.equal(options({ body: { choices: [{ label: 'Yes' }, { label: 'No' }], suggestion: 'Think about it later.' } }).some(x => x.suggested), false);
});

test('Done-when lines are in a card that is not running only to open on hover; a running card keeps them open', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- first thing\n- second thing\n' }), T('a', 'P', 'ready', { line: 1 })];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const idle = cardHtml(cardModel(by.P, by));
  assert.match(idle, /<div class="oc"[^>]*>/, 'not running: no run class, so the CSS opens the lines on hover only');
  assert.match(idle, /First thing[\s\S]*Second thing/);
  const run = Object.fromEntries(outcomes([ts[0], T('a', 'P', 'running', { line: 1 })], { now: 5 }).map(o => [o.id, o]));
  assert.match(cardHtml(cardModel(run.P, run)), /class="oc run/);
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  assert.match(css, /\.oc:not\(\.run\):not\(\.ci\):not\(\.review\) \.oc-rows:not\(\.kids\) \{ display:none/);
  assert.match(css, /\.oc:not\(\.run\):not\(\.ci\):not\(\.review\):hover \.oc-rows:not\(\.kids\)/);
});

test('a done card opens its lines on hover, every line met', () => {
  const ts = [T('P', null, 'done', { body: 'Done when\n- first thing\n- second thing\n', updated: 1796000000000 }), T('a', 'P', 'done', { line: 1 }), T('b', 'P', 'done', { line: 2 })];
  const by = Object.fromEntries(outcomes(ts, { now: 1796100000000 }).map(o => [o.id, o]));
  const m = cardModel(by.P, by);
  assert.equal(m.done, true);
  const html = cardHtml(m);
  assert.match(html, /oc done/);
  assert.match(html, /First thing[\s\S]*Second thing/);
  assert.equal((html.match(/class="oc-row m ok"/g) ?? []).length, 2, 'both lines met, each checked');
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  assert.match(css, /\.oc:not\(\.run\):not\(\.ci\):not\(\.review\):hover \.oc-rows:not\(\.kids\)/, 'a done card is not running, so the hover rule for any card opens its lines');
});

test('only a ticket held by one of your open questions is an amber cell with a question mark; one that waits on a merge is not', () => {
  const ts = [T('P', null, 'running', { body: 'Done when\n- one\n' }), T('q', 'P', 'waiting', { line: 1 }), T('m', 'P', 'waiting', { line: 1, explain: 'waits for checks on pull request 12' })];
  ctx.asking = new Set(['q']);
  try {
    const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
    const m = cardModel(by.P, by), cells = m.lines[0].cells;
    assert.equal(cells.find(c => c.id === 'q').c, 'q');
    assert.equal(cells.find(c => c.id === 'm').c, 'g');
    const html = cardHtml(m);
    assert.match(html, /<a class="c q oc-tk"[^>]*data-tk="q"[^>]*><span class="oc-tip">/, 'no text in the cell, only its hover');
    assert.match(html, /<a class="c g oc-tk"[^>]*data-tk="m"/);
  } finally { resetCtx(); }
});

test('a cell hover says the ticket and its live time per state, then the title, then what matters now', () => {
  const now = Date.now(), min = n => now - n * 60000;
  const ts = [T('P', null, 'running', { body: 'Done when\n- one\n' }),
    T('r', 'P', 'running', { line: 1, updated: min(3), now: { label: 'Build', act: 'Editing web/logic.js' } }),
    T('y', 'P', 'waiting', { line: 1, updated: min(20) }), T('x', 'P', 'stopped', { line: 1, updated: min(40), intent: 'failed' }),
    T('o', 'P', 'ready', { line: 1, blockers: ['r'] }), T('d', 'P', 'done', { line: 1, updated: new Date(2026, 11, 2, 15, 42).getTime() })];
  const by = Object.fromEntries(outcomes(ts, { now, runs: [{ ticket: 'r', state: 'running', started: min(7) }] }).map(o => [o.id, o]));
  const html = cardHtml(cardModel(by.P, by));
  const tip = id => html.match(new RegExp(`data-tk="${id}"[^>]*>[\\s\\S]*?</span></span></a>`))[0];
  assert.match(tip('r'), /data-since="\d+" data-mode="for"><\/span>/, 'running: the run start and a mode, no text');
  assert.match(tip('r'), /data-all="\[&quot;Build&quot;\]">Build</); assert.match(tip('r'), /<span class="act">Editing web\/logic\.js<\/span>/, 'then the agent status line');
  assert.match(tip('y'), /data-mode="ago"><\/span>/);
  assert.match(tip('y'), /Click to answer/);
  assert.doesNotMatch(html, /\d+ m(in)? ago/, 'no relative time in the markup');
  assert.match(tip('o'), /Waits for <b[^>]*>r<\/b>/);
  assert.match(tip('d'), /Dec 2, 3:42 pm/);
  assert.match(tip('d'), /class="n">D</, 'title follows the time');
});

test('a to-do cell says its place in the whole run order (the queue), and no place when the queue does not hold it', () => {
  const ts = [T('P', null, 'running', { body: 'Done when\n- one\n' }), T('r', 'P', 'running', { line: 1 }), T('a', 'P', 'ready', { line: 1 })];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  assert.match(cardHtml(cardModel(by.P, by, { place: { a: 7 } })), /#7 in line/);
  assert.doesNotMatch(cardHtml(cardModel(by.P, by)), /in line/, 'no queue place: no number, never a local 1');
});

test('a running cell offers its latest step to flip, and the turn survives a redraw', () => {
  const ts = [T('P', null, 'running', { body: 'Done when\n- one\n' }), T('r', 'P', 'running', { line: 1, now: { label: 'Build', act: 'Editing web/logic.js' } })];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const html = cardHtml(cardModel(by.P, by));
  assert.match(html, /<span class="m r"><span data-all="\[&quot;Build&quot;\]">Build<\/span>/, 'the flip holds labels only; the status line is its own line');
});

test('the card age (timeText) counts up for a run and says how long ago otherwise', () => {
  assert.equal(timeText(0, 'for', 65000), '1:05');
  assert.equal(timeText(0, 'for', 3725000), '1:02:05');
  assert.equal(timeText(0, 'ago', 20 * 60000), '20 min ago');
  assert.equal(timeText(0, 'ago', 3 * 3600000), '3 h ago');
  assert.equal(timeText(0, 'ago', 10000), 'Just now');
  assert.equal(timeText(0, 'dur', 12 * 60000), '12 min');
});

test('a Done-when line that no ticket serves says why once: muted with its wait on hover, Review not reached, or Not filed', () => {
  const body = 'Done when\n- Brand finalists shown\n- I picked the brand\n- Merch objects shown\n- Site and app ship\n- Docs read\n';
  const lines = [{ line: 1, state: 'open' }, { line: 2, state: 'not met', waits: 'owner' }, { line: 3, state: 'not met', waits: [1, 2] }, { line: 4, state: 'not met', waits: null }, { line: 5, state: 'open' }];
  const ts = [T('P', null, 'ready', { body, lines: lines.map((r, i) => ({ ...r, text: body.split('\n')[i + 1].slice(2) })) }), T('a', 'P', 'running', { line: 1 })];
  const by = byOf(ts), m = cardModel(by.P, by), html = cardHtml(m);
  assert.deepEqual(m.lines.map(l => [l.after ?? null, l.say ?? null]), [[null, null], ['After your pick', null], ['After Brand finalists shown and I picked the brand', null], [null, 'Not filed'], [null, 'Review not reached']]);
  assert.doesNotMatch(html, /No ticket yet/);
  assert.equal((html.match(/class="oc-row wait" data-why/g) ?? []).length, 2, 'the two waiting lines are muted rows');
  assert.match(html, /I picked the brand<\/span><span class="tks"><\/span><span class="oc-tip"><span class="n">Not started<\/span><span class="wt">After your pick<\/span>/, 'nothing on its right; the hover says Not started and why');
  assert.equal((html.match(/>Not filed</g) ?? []).length, 1);
  assert.equal((html.match(/>Review not reached</g) ?? []).length, 1);
  const held = [ts[0], T('a', 'P', 'ready', { line: 1, blockers: ['X'] }), T('X', null, 'ready')];
  const quiet = { signed: [[{ ...ts[0], signed: true }, ts[1]], {}], held: [held, {}], paused: [ts, { ctx: { ...ctx, paused: true } }] };
  for (const [name, [qs, opt]] of Object.entries(quiet)) {
    const q = byOf(qs), h = cardHtml(cardModel(q.P, q, opt));
    if (name === 'held') assert.ok(q.P.held, 'the outcome is held');
    assert.doesNotMatch(h, /Not filed|Review not reached|data-why/, `a ${name} outcome adds nothing to its lines`);
  }
});

test('every question with choices ends with Something else, which asks for a written answer', async () => {
  const { answerOptions: options } = await import('../web/model/questions.js');
  const o = options({ body: { choices: ['Yes', 'No'] } });
  assert.deepEqual(o.map(x => x.label), ['Yes', 'No', 'Something else']);
  assert.equal(o.at(-1).other, true);
  assert.deepEqual(options({ body: { text: 'A free question' } }), []);
});

test('a long suggestion is matched by its first clause, not by a later optional step', async () => {
  const { options } = await import('../web/model/questions.js');
  const o = options({ body: { choices: ['Move to the Gamma board and fix runsCheck there', 'Disable the two stale workflows in repo-b only', 'Cancel'], suggestion: "Move it to the Gamma board as: a ticket. The change: fix it. Optionally, disable the two stale workflows in repo-b." } });
  assert.deepEqual(o.map(x => x.suggested), [true, false, false]);
});

test('a running ticket shows its step label, and its status line only in its cell hover, never in the review badge', () => {
  const ts = [T('P', null, 'running', { body: 'Done when\n- one\n', now: { label: 'Judging the done-when lines', act: 'Reading web/card.js' } }), T('a', 'P', 'running', { line: 1, now: { label: 'Build', act: 'Editing web/logic.js' } })];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const html = cardHtml(cardModel(by.P, by));
  assert.match(html, /<span class="act">Editing web\/logic\.js<\/span>/);
  assert.doesNotMatch(html, /Reading web\/card\.js/, 'the head\'s action is not in the badge');
  assert.match(html, /Build/);
  assert.match(html, /oc-badge rev[^>]*>[\s\S]*?<span>Judging the done-when lines</);
});

test('the question box shows its position, no Skip, a compare, a video and pick-several options', async () => {
  const { askNodeHtml, qMedia } = await import('../web/views/question.js');
  const att = [{ name: 'before.png', type: 'image/png', hash: 'a' }, { name: 'after.png', type: 'image/png', hash: 'b' }, { name: 'demo.mp4', type: 'video/mp4', hash: 'c' }];
  const a = { t: { id: 'X-1', title: 't' }, q: { round: 1, body: { text: 'Which?', multi: true, choices: ['One', 'Two'], attachments: att } } };
  const html = askNodeHtml(a, { pick: ['One'], pos: { n: 2, of: 3 } });
  assert.match(html, /2 of 3/);
  assert.doesNotMatch(html, /data-act="gskip:/, 'no Skip: a question is never passed over');
  assert.match(html, /class="cmp"/);
  assert.match(html, /<video class="qvid"/);
  assert.match(html, /role="checkbox"/);
  assert.doesNotMatch(html, /Pick any that apply/, 'no helper line under the choices');
  assert.doesNotMatch(askNodeHtml({ ...a, q: { round: 1, body: { text: 'Which?', choices: ['One'] } } }, { pos: { n: 1, of: 1 } }), /gskip|1 of 1/);
  assert.equal(qMedia({ body: {} }), '');
});

// ---- Track B: every state of an outcome and of an outcome that holds outcomes ----------------------------------------
const byOf = (ts, now = 5) => Object.fromEntries(outcomes(ts, { now }).map(o => [o.id, o]));
const html = (ts, id = 'P') => { const by = byOf(ts); return cardHtml(cardModel(by[id], by)); };

test('a held ticket (waits on a merge or a check) is a hollow g cell with no place number, never a to-do cell', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('h', 'P', 'held', { line: 1, why: 'waits for checks on pull request 12' }), T('t', 'P', 'ready', { line: 1 })];
  const by = byOf(ts), m = cardModel(by.P, by, { place: { t: 4, h: 3 } });
  assert.deepEqual(m.lines[0].cells.map(c => [c.id, c.c, c.place]), [['h', 'g', null], ['t', 'n', 4]]);
  assert.match(cardHtml(m), /c g oc-tk[^>]*data-tk="h"[^>]*><svg class="trace"[\s\S]*?<span class="oc-tip">[\s\S]*?Waits on a merge/);
  assert.equal(m.asks, 0, 'a held ticket does not ask you');
});

test('while the whole factory is paused no child outcome says Merging', () => {
  const mk = () => [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'ready', { body: 'Done when\n- x\n' }), T('h', 'C', 'held', { why: 'waits for checks on pull request 12' })];
  ctx.paused = true;
  try { assert.doesNotMatch(html(mk()), /Merging/); } finally { resetCtx(); }
  assert.match(html(mk()), /kq mg"/);
});

test('a child outcome whose ticket waits on a merge, at any depth, says Merging, with or without a question', () => {
  const mk = extra => [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'ready', { body: 'Done when\n- x\n' }), T('h', 'C', 'held', { why: 'waits for checks on pull request 12' }), ...extra];
  assert.match(html(mk([])), /<span class="kq mg" role="img" title="Merging on GitHub" aria-label="Merging on GitHub"><\/span>/, 'the GitHub mark alone, no word');
  assert.doesNotMatch(html(mk([])), /kq mg[^>]*>Merging/);
  ctx.asking = new Set(['q']);
  try { const h = html(mk([T('q', 'C', 'waiting')])); assert.match(h, /kq qn[^>]*>1 Q</); assert.match(h, /kq mg/, 'the merge mark shows beside the question: every badge rolls up from any open ticket below'); } finally { resetCtx(); }
});

test('a to-do ticket that waits on another ticket keeps its place in line and says what it waits on', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('run', 'P', 'running', { line: 1 }), T('b', 'P', 'ready', { line: 1, blockers: ['run'], rank: 9 }), T('f', 'P', 'ready', { line: 1, rank: 1 })];
  const by = byOf(ts), cs = Object.fromEntries(cardModel(by.P, by, { place: { f: 2, b: 5 } }).lines[0].cells.map(c => [c.id, c]));
  assert.equal(cs.b.place, 5); assert.equal(cs.b.after, 'run'); assert.equal(cs.f.place, 2, 'the queue place, not a local count');
  assert.match(cardHtml(cardModel(by.P, by, { place: { b: 5 } })), /data-tk="b"[^>]*>5<span class="oc-tip">[\s\S]*?#5 in line[\s\S]*?Waits for <b[^>]*>run<\/b>/);
  assert.match(cardHtml(cardModel(by.P, by)), /data-tk="b"[^>]*><span class="oc-tip">[\s\S]*?Waits for <b[^>]*>run<\/b>/, 'no place from the order: no number');
});

test('a ticket that waits on a ticket of another outcome is blocked until that one is done', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('p1', 'P', 'ready', { line: 1, blockers: ['o1'] }), T('Q', null, 'ready', { body: 'Done when\n- z\n' }), T('o1', 'Q', 'done'), T('o2', 'Q', 'running'), T('p2', 'P', 'ready', { line: 1, blockers: ['o2'] })];
  const by = byOf(ts), cs = Object.fromEntries(cardModel(by.P, by, { place: { p1: 3, p2: 9 } }).lines[0].cells.map(c => [c.id, c]));
  assert.equal(cs.p1.after, null, 'its blocker is done in the other outcome'); assert.equal(cs.p1.place, 3);
  assert.equal(cs.p2.after, 'o2'); assert.equal(cs.p2.place, 9);
});

test('the tickets right under a compound outcome carry their queue place, not a count among themselves', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C1', 'P', 'ready', { body: 'Done when\n- x\n' }), T('k1', 'C1', 'ready'), T('C2', 'P', 'ready', { body: 'Done when\n- y\n' }), T('k2', 'C2', 'ready'), T('loose', 'P', 'ready')];
  const by = byOf(ts), m = cardModel(by.P, by, { place: { loose: 6, k1: 2, k2: 3 } });
  assert.deepEqual(m.lines.find(l => l.cells.length).cells.map(c => [c.id, c.place]), [['loose', 6]]);
});

test('a child card opens on the left when the chain would leave the window, and on the right otherwise', async () => {
  const { popLeft } = await import('../web/card/hover.js');
  assert.equal(popLeft({ left: 100, right: 520 }, 420, 1700), 534);
  assert.equal(popLeft({ left: 1100, right: 1520 }, 420, 1700), 666, 'no room on the right: to the left of the card');
  assert.equal(popLeft({ left: 20, right: 440 }, 420, 600), 172, 'no room either side: kept inside the window');
  assert.ok(popLeft({ left: 20, right: 440 }, 420, 600) >= 8);
});

test('every state draws: running, idle, one and many questions, signed, stopped, done, review, held, empty, many tickets', () => {
  const L = 'Done when\n- a\n- b\n';
  const mk = (head, kids) => [T('P', null, head.stage ?? 'ready', { body: L, ...head }), ...kids.map(([id, st, x]) => T(id, 'P', st, { line: 1, ...x }))];
  ctx.asking = new Set(['q1', 'q2', 'q3']);
  try {
    const cases = {
      run: [mk({}, [['a', 'running'], ['b', 'ready']]), /oc run/], idle: [mk({}, [['a', 'ready']]), /class="oc"/],
      one: [mk({}, [['q1', 'waiting']]), /1 question</], many: [mk({}, [['q1', 'waiting'], ['q2', 'waiting'], ['q3', 'waiting']]), /3 questions</],
      signed: [mk({ signed: true }, [['a', 'ready']]), /class="oc-sign"/], stopped: [mk({}, [['a', 'stopped']]), /A run failed/],
      done: [mk({ stage: 'done' }, [['a', 'done'], ['b', 'done']]), /oc done/], review: [mk({ stage: 'running', now: { label: 'Judging' } }, [['a', 'done'], ['b', 'done']]), /oc-badge rev[^>]*>[\s\S]*?Judging/],
      held: [mk({}, [['a', 'held', { why: 'waits for checks on pull request 12' }]]), /c g oc-tk/], empty: [mk({}, []), /Review not reached/],
      lots: [mk({}, Array.from({ length: 9 }, (_, i) => [`m${i}`, i < 2 ? 'done' : 'ready'])), /oc-tk more/],
    };
    for (const [name, [ts, re]] of Object.entries(cases)) assert.match(html(ts), re, name);
  } finally { resetCtx(); }
});

test('a compound outcome draws every state at three levels: questions add up, a failure and a review show at the top', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'ready', { body: 'Done when\n- b\n' }), T('D', 'C', 'ready', { body: 'Done when\n- c\n' }),
    T('E', 'D', 'running', { body: 'Done when\n- d\n', now: { label: 'Judging' } }), T('x', 'E', 'done'), T('w', 'D', 'waiting'), T('f', 'D', 'stopped')];
  ctx.asking = new Set(['w']);
  try {
    const by = byOf(ts), top = cardModel(by.P, by);
    assert.equal(top.asks, 1); assert.equal(top.stopped, true); assert.doesNotMatch(top.review, /in review/);
    const h = cardHtml(top);
    assert.match(h, /1 question</); assert.match(h, /A run failed/); assert.match(h, /oc-badge rev/); assert.match(h, /oc-kid holds/);
    const mid = cardModel(by.C, by); assert.equal(mid.kids[0].q, 1); assert.equal(mid.kids[0].x, true); assert.equal(mid.kids[0].rev, 'Reviewing');
  } finally { resetCtx(); }
});

test('a line ties the tickets its indented detail row names', () => {
  const ts = [
    T('OSS-1', null, 'ready', { body: '## Done when\n\n* Every repository has one audit\n  OSS-2 and OSS-3 are Done.\n* Picks filed\n' }),
    T('OSS-2', 'OSS-1', 'running'), T('OSS-3', 'OSS-1', 'ready'),
  ];
  const outs = outcomes(ts), by = Object.fromEntries(outs.map(o => [o.id, o]));
  const m = cardModel(by['OSS-1'], by);
  assert.deepEqual(m.lines[0].cells.map(c => c.id).sort(), ['OSS-2', 'OSS-3']);
  assert.ok(!m.lines.some(l => l.loose), 'no "Not tied to a line" row');
});

test('an outcome that holds outcomes puts its own tickets on the lines that name them', () => {
  const ts = [
    T('OSS-1', null, 'ready', { body: '## Done when\n\n* Checks fail closed\n  Tickets: OSS-3.\n* Child done\n  OSS-2 is Done.\n' }),
    T('OSS-2', 'OSS-1', 'ready', { body: '## Done when\n\n* x\n' }), T('OSS-5', 'OSS-2', 'ready'),
    T('OSS-3', 'OSS-1', 'running'), T('OSS-4', 'OSS-1', 'ready'),
  ];
  const outs = outcomes(ts), by = Object.fromEntries(outs.map(o => [o.id, o]));
  const m = cardModel(by['OSS-1'], by);
  assert.ok(m.kids?.length, 'child outcome row stays');
  assert.deepEqual(m.lines.filter(l => l.cells.length).map(l => [l.text, l.cells.length]), [['Checks fail closed', 1], ['Not tied to a line', 1]]);
  assert.equal(m.lines.length, 4, 'every line shows, with the child row that serves none');
});

test('a card that holds outcomes keeps its own lines out of the always-shown child block', () => {
  const html = cardHtml({ id: 'OSS-1', title: 'T', kids: [{ id: 'OSS-2', title: 'K' }], lines: [{ text: 'L', met: false, cells: [] }] });
  const kidsBlock = html.match(/<div class="oc-rows kids">([\s\S]*?)<\/div><div class="oc-rows oc-lines">/);
  assert.ok(kidsBlock, 'lines sit in their own block after the child block');
  assert.ok(!kidsBlock[1].includes('oc-row '), 'no line row inside the child block');
});

test('a ticket with job owner says For you on its cell, its card and its graph node, and reads as a question (blue) once it is asked', async () => {
  const { graphData } = await import('../web/model/graph-data.js');
  const mk = () => [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'ready', { body: 'Done when\n- x\n', job: 'owner' }), T('m', 'C', 'ready', { line: 1, job: 'owner' }), T('b', 'C', 'ready', { line: 1, job: 'build' })];
  const run = () => { const by = byOf(mk()); return { by, m: cardModel(by.C, by), h: cardHtml(cardModel(by.C, by)) }; };
  ctx.asking = new Set();
  let r = run();
  assert.equal(r.m.lines[0].cells.find(c => c.id === 'm').fy, 'y');
  assert.equal(r.m.lines[0].cells.find(c => c.id === 'b').fy, null, 'a build ticket is not for you');
  assert.match(r.h, /data-tk="m"[\s\S]*?<b class="fy y"[^>]*>For you<\/b>/); /* the chip is in the cell's tip, not on the cell */ assert.doesNotMatch(r.h, /data-tk="b"[^>]*>[\s\S]{0,80}For you/);
  assert.match(r.h, /<b class="fy y"[^>]*>For you<\/b>/);
  ctx.asking = new Set(['m', 'C']);
  try { r = run(); assert.match(r.h, /data-tk="m"[\s\S]*?<b class="fy q"[^>]*>For you<\/b>/); assert.match(r.h, /<b class="fy q"[^>]*>For you<\/b>/); } finally { resetCtx(); }
  const g = graphData(Object.values(byOf(mk())), { focus: 'C', now: 5 }).nodes.find(n => n.id === 'm');
  assert.equal(g.job, 'owner', 'the node carries the job so the graph can badge it');
});

test('the review scribble is a flat infinity sign from its first frame: one whole trail of even weight, no ball, tilt or turn', () => {
  const strokes = [];
  const g = { clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() { strokes.push({ w: g.lineWidth, a: g.globalAlpha }); } };
  const cv = { clientWidth: 20, width: 0, height: 0, getContext: () => g };
  const q = [];
  const s = createScribble({ doc: { querySelectorAll: () => [cv], querySelector: () => cv }, raf: f => { q.push(f); return q.length; }, caf() {}, reduce: () => false, readAccent: () => '#abc', rand: () => .5 });
  assert.equal(s.wake(), true); q.shift()(16);
  assert.ok(strokes.length > 60, 'the whole trail is on the first frame');
  assert.equal(new Set(strokes.map(x => x.w)).size, 1, 'one even weight along the line: nothing is nearer or further');
  assert.ok(strokes[strokes.length - 1].a > strokes[0].a, 'the tail fades into the head');
});

test('with reduced motion the scribble is drawn once per wake and no animation frame stays queued', () => {
  let draws = 0;
  const g = { clearRect() { draws++; }, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} };
  const cv = { clientWidth: 20, width: 0, height: 0, getContext: () => g };
  const q = [];
  const s = createScribble({ doc: { querySelectorAll: () => [cv], querySelector: () => cv }, raf: f => { q.push(f); return q.length; }, caf() {}, reduce: () => true, readAccent: () => '#abc', rand: () => .5 });
  assert.equal(s.wake(), true); assert.equal(draws, 1, 'drawn once');
  assert.equal(q.length, 0, 'no frame queued'); assert.equal(s.running, false);
  assert.equal(s.wake(), true); assert.equal(draws, 2, 'a new wake draws once more'); assert.equal(q.length, 0);
});

test('a ticket whose role sends its findings to the owner says Findings to you, apart from For you', () => {
  ctx.asking = new Set();
  for (const role of ['owner-review', 'audit-pick', 'design-review']) {
    const by = byOf([T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('a', 'P', 'running', { line: 1, roles: [role] }), T('b', 'P', 'ready', { line: 1, roles: ['other'] })]);
    const h = cardHtml(cardModel(by.P, by));
    assert.match(h, /class="c r oc-tk to-you"[^>]*data-tk="a"/, role); // the chip is in the tip; the cell carries no role class (it collided with the chip's .fy style)
    assert.match(h, /<b class="fy f"[^>]*>[\s\S]*?Findings to you<\/b>/);
    assert.doesNotMatch(h, /data-tk="b"[^>]*>[\s\S]{0,60}Findings/); assert.doesNotMatch(h, /<a class="c [^"]*\bfy\b/);
  }
  const by = byOf([T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('a', 'P', 'ready', { line: 1, job: 'owner', roles: ['audit-pick'] })]);
  assert.equal(cardModel(by.P, by).lines[0].cells[0].fy, 'y', 'a question for him stays For you');
});

test('the Tickets list marks a ticket for him and one whose findings come to him', async () => {
  const { ticketsHtml } = await import('../web/views/outcome.js');
  const o = { id: 'P', kids: [T('a', 'P', 'ready', { job: 'owner' }), T('b', 'P', 'ready', { roles: ['design-review'] }), T('c', 'P', 'ready', { job: 'build' })] };
  const h = ticketsHtml(o, {});
  assert.match(h, /data-ticket="a"[\s\S]*?class="fy y"[^>]*>For you</);
  assert.match(h, /data-ticket="b"[\s\S]*?class="fy f"[^>]*>[\s\S]*?Findings to you</);
  assert.equal((h.match(/class="fy /g) ?? []).length, 2);
});

test('hovering a graph card moves nothing: no hover transform on a node', () => {
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8') + readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /:hover[^{]*\{[^}]*(transform|translate|margin|top:\s*-)/);
});

test('a child outcome whose own head asks a question shows the Question cell, as one whose ticket asks does', () => {
  // A review head, waiting on a question to the owner, with only done and stopped tickets under it.
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'waiting', { body: 'Done when\n- x\n', job: 'review' }), T('d', 'C', 'done'), T('s', 'C', 'stopped')];
  ctx.asking = new Set(['C']);
  try { const by = byOf(ts), m = cardModel(by.P, by); assert.equal(m.kids[0].q, 1); assert.match(cardHtml(m), /kq qn[^>]*data-ask-node="C"[^>]*>1 Q</); } finally { resetCtx(); }
  ctx.asking = new Set();
  try { const by = byOf(ts); assert.equal(cardModel(by.P, by).kids[0].q, 0, 'no open question, no cell'); } finally { resetCtx(); }
});

test('a card is never made transparent, and no card or cell takes a focus ring', () => {
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8') + readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.oc(\.paused)? \.oc-card\s*\{[^}]*opacity/);
  assert.doesNotMatch(css, /\.oc-kid:not\(\.focus\)\s*\{[^}]*opacity/);
  assert.doesNotMatch(css, /\.gn:not\([^)]*\)\s*\{[^}]*opacity/);
  assert.doesNotMatch(css, /\.gn\.sel\s*\{[^}]*outline:\s*2px/);
});

// A redraw of the graph that changes nothing writes nothing: tests/graph-draw.test.mjs draws it twice in the test DOM; the page side
// (setHtml) is tested in core-mount.test.mjs, and the canvas keeping the same world across draws on the test DOM in page-dom.test.mjs.

test('one quiet grey done look on the rail cell, child tick, chip and circle', () => {
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8'), app = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8');
  for (const re of [/\.oc-kid \.kdone \{[^}]*background:var\(--done\); color:var\(--done-ink\)/, /\.oc \.chk \{[^}]*background:var\(--done\); color:var\(--done-ink\)/, /\.oc-tk\.more\.done \{[^}]*background-color:var\(--done\); color:var\(--done-ink\)/]) assert.match(css, re);
  assert.match(readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8'), /\.c\.d \{ --cell-bg:var\(--done\);[^}]*--cell-mark:var\(--done-ink\)/);
  assert.doesNotMatch(css, /\.c\.d[^{]*\{[^}]*var\(--ok\)|\.mk\.d \{[^}]*var\(--ok\)|\.kdone \{[^}]*var\(--ok\)|\.chk \{[^}]*var\(--ok\)/, 'no bright green done mark');
});

test('the Merging mark rolls up from a ticket two outcomes down and from a nested outcome head', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'ready', { body: 'Done when\n- x\n' }), T('G', 'C', 'ready', { body: 'Done when\n- y\n' }), T('h', 'G', 'held', { why: 'waits for checks on pull request 12', line: 1 })];
  assert.match(html(ts), /kq mg/);
  const ts2 = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'ready', { body: 'Done when\n- x\n' }), T('k', 'C', 'ready'), T('D', 'P', 'ready', { body: 'Done when\n- y\n' }), T('k2', 'D', 'ready')];
  assert.doesNotMatch(html(ts2), /kq mg/, 'nothing merging: no mark');
});

test('a head whose run only waits to start again shows no review badge and no border spinner; a live run shows both', () => {
  const ts = [T('P', null, 'running', { body: 'Done when\n- a\n' }), T('k', 'P', 'done', { line: 1 })];
  const draw = runs => { const by = Object.fromEntries(outcomes(ts, { now: 5, runs }).map(o => [o.id, o])); return cardHtml(cardModel(by.P, by)); };
  assert.doesNotMatch(draw([{ ticket: 'P', state: 'waiting' }]), /oc-badge rev|oc-revring/);
  const on = draw([{ ticket: 'P', state: 'running' }]);
  assert.match(on, /oc-badge rev/);
  assert.match(on, /class="oc-revring"/);
});

test('a ticket whose run only waits to start again does not open its card as running', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- one\n' }), T('a', 'P', 'running', { line: 1 })];
  const model = runs => { const by = Object.fromEntries(engineOutcomes(ts, { runs }).map(o => [o.id, o])); return cardModel(by.P, by); };
  const waits = model([{ ticket: 'a', state: 'waiting' }]);
  assert.ok(!waits.running);
  assert.doesNotMatch(cardHtml(waits), /class="oc run/);
  assert.equal(waits.lines[0].cells[0].c, 'p');
  assert.match(cardHtml(model([{ ticket: 'a', state: 'running' }])), /class="oc run/);
});

test('each icon variable holds one icon, and the border spinner draws under the badges', () => {
  const css = f => readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');
  assert.doesNotMatch(css('app.css'), /url\("[^"]*"\)\s*--/, 'a missing ; joins two icon variables, and both draw as solid squares');
  const z = Object.fromEntries([...css('app.css').matchAll(/--z-([a-z]+):(-?\d+)/g)].map(m => [m[1], Number(m[2])]));
  const of = sel => z[css('card.css').split('\n').find(l => l.startsWith(sel)).match(/z-index:var\(--z-([a-z]+)\)/)[1]];
  assert.ok(of('.oc-revring {') < of('.oc-badges {'));
});

test('a running cell tip carries the agent status line; a cell that does not run carries none', () => {
  const ts = [T('P', null, 'ready', { body: 'Done when\n- one\n' }), T('a', 'P', 'running', { line: 1, now: { label: 'Build', act: 'Editing <web> files' } })];
  const html = runs => { const by = Object.fromEntries(engineOutcomes(ts, { runs }).map(o => [o.id, o])); return cardHtml(cardModel(by.P, by)); };
  assert.match(html([{ ticket: 'a', state: 'running' }]), /<span class="act">Editing &lt;web&gt; files<\/span>/);
  assert.doesNotMatch(html([{ ticket: 'a', state: 'waiting' }]), /class="act"/);
});

test('every child outcome row shows its tickets as cells, or a word that says its state', () => {
  const sub = (id, extra = {}) => T(id, 'P', 'ready', { body: 'Done when\n- x\n', ...extra });
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }),
    sub('Run'), T('r', 'Run', 'running'),
    sub('Queued'), T('n', 'Queued', 'ready'),
    sub('Held'), T('h', 'Held', 'ready', { blockers: ['r'] }),
    sub('Free'), T('f', 'Free', 'ready'),
    sub('Done', { stage: 'done' }), T('d', 'Done', 'done'),
    sub('Gone'), T('g', 'Gone', 'stopped', { intent: 'cancelled' }),
    sub('Fail'), T('x', 'Fail', 'stopped')];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const html = cardHtml(cardModel(by.P, by, { place: { n: 3 } }));
  const rows = html.split('<div class="oc-kid').slice(1).map(r => r.split('<div class="oc-rows')[0]);
  assert.equal(rows.length, 7);
  for (const r of rows) assert.ok(/class="c [a-z][^"]*oc-tk/.test(r) || /class="kw[^"]*">[^<]+</.test(r) || /class="kdone"/.test(r), `a row with neither cells nor a state word: ${r.slice(0, 120)}`);
  const row = id => rows.find(r => r.includes(`data-kid-id="${id}"`));
  const word = id => row(id).match(/class="kw[^"]*">([^<]+)</)?.[1] ?? null;
  assert.deepEqual(['Run', 'Queued', 'Held', 'Free', 'Done', 'Gone', 'Fail'].map(word), [null, '#3 in line', 'Waits on r', 'Ready', null, 'Not filed', null]);
  assert.match(row('Done'), /class="kdone"/);
  for (const r of rows) assert.doesNotMatch(r.match(/<a class="kl"[\s\S]*?<\/a>/)[0].slice(2), /<a /, 'no link inside the row link');
  assert.match(row('Run'), /<\/a><span class="tks"><a class="c r oc-tk"[^>]*href="[^"]*r"[^>]*data-tk="r" data-oc-go/);
});

test('a Done-when line the review marks met shows its own check beside its tickets; a reopened line loses it', () => {
  const body = 'Done when\n- Proven line\n- Reopened by a ticket\n- Judged not met\n- Met with no ticket\n';
  const rec = [{ line: 1, state: 'met' }, { line: 2, state: 'met' }, { line: 3, state: 'not met' }, { line: 4, state: 'met' }];
  const ts = [T('P', null, 'ready', { body, lines: rec.map((r, i) => ({ ...r, text: body.split('\n')[i + 1].slice(2) })) }),
    T('a', 'P', 'done', { line: 1 }), T('b', 'P', 'done', { line: 2 }), T('n', 'P', 'ready', { line: 2 }), T('c', 'P', 'done', { line: 3 })];
  const by = byOf(ts), m = cardModel(by.P, by), html = cardHtml(m);
  assert.deepEqual(m.lines.map(l => !!l.ok), [true, false, false, true], 'met and no open ticket: checked; a new open ticket or a not-met verdict: unchecked');
  assert.equal((html.match(/class="oc-met"/g) ?? []).length, 2, 'one check mark on each proven row');
  assert.match(html, /<span class="oc-met" role="img" aria-label="Met at review">[\s\S]*?<\/span><span class="lb">Proven line/, 'the mark sits before the line words, apart from the ticket cells');
  assert.match(html, /<div class="oc-row m" data-line tabindex="0"><span class="oc-ring" role="img" aria-label="Not met yet"><\/span><span class="lb">Reopened by a ticket/, 'a reopened line is back to its ring');
  assert.match(readFileSync(new URL('../web/card.css', import.meta.url), 'utf8'), /\.oc-row:not\(\.loose\) \{ grid-template-columns:18px /, 'a line row gives its mark its own column');
});

test('each Done-when line draws one mark from the line state the engine returns, with a name for screen readers', () => {
  const proof = { target: { comparison: '>=', number: 1, unit: 'count' } }, tp = state => ({ proof, state, lock: { locked: state === 'locked', waitsFor: 0 }, checkIns: [] });
  const rec = [{ line: 1, state: 'not met' }, { line: 2, state: 'met' }, { line: 3, proof, mark: null },
    { line: 4, proof, typedProof: tp('locked') }, { line: 5, state: 'met', proof, typedProof: tp('met') },
    { line: 6, proof, typedProof: tp('not met') }, { line: 7, proof, typedProof: tp('waiting') }, { line: 8, proof, locked: true }];
  const body = `Done when\n${rec.map(r => `- Line ${r.line}`).join('\n')}\n`;
  const by = byOf([T('P', null, 'ready', { body, lines: rec.map(r => ({ ...r, text: `Line ${r.line}` })) })]), html = cardHtml(cardModel(by.P, by));
  const mark = n => html.split('<div class="oc-row').find(r => r.includes(`<span class="lb">Line ${n}<`)).match(/^[^>]*>(<span class="([^"]+)" role="img" aria-label="([^"]+)">[\s\S]*?)<span class="lb">/);
  assert.deepEqual(rec.map(r => mark(r.line).slice(2, 4)), [['oc-ring', 'Not met yet'], ['oc-met', 'Met at review'], ['oc-fp fp-wait', 'Waiting for proof'],
    ['oc-fp fp-lock', 'Proof locked'], ['oc-fp fp-ok', 'Met with proof'], ['oc-fp fp-bad', 'Proof not met'], ['oc-fp fp-wait', 'Waiting for proof'], ['oc-fp fp-lock', 'Proof locked']]);
  assert.equal(mark(1)[1], '<span class="oc-ring" role="img" aria-label="Not met yet"></span>', 'a line with no proof spec draws the plain ring');
  assert.equal(mark(2)[1], '<span class="oc-met" role="img" aria-label="Met at review"><svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg></span>', 'and the check it drew before');
  for (const n of [3, 4, 5, 6, 7]) assert.match(mark(n)[1], /<svg class="ico" width="18" height="18" viewBox="0 0 24 24"[^>]*stroke-width="2"[^>]*><path d="M12 10a2 2 0 0 0-2 2/, `line ${n}: the 18 px Lucide fingerprint`);
  assert.match(mark(5)[1], /<i><svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"\/><\/svg><\/i><\/span>$/, 'met with proof carries the small check badge');
  assert.doesNotMatch(mark(3)[1] + mark(6)[1], /<i>/, 'only a met proof line has the badge');
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  assert.match(css, /\.oc-fp\.fp-lock \{ color:var\(--edge\) \}/, 'a locked proof is the quiet edge grey');
  assert.doesNotMatch(css, /fp-chk|oc-fp-pulse/, 'no checking pulse: the state is gone');
  assert.match(css, /\.oc-fp\.fp-bad \{ border-radius:50%; background:var\(--bad\)/, 'not met sits on a red disc');
});

test('under its title a card says how many lines wait for proof, how many are not met, and the next check in Eastern', () => {
  const proof = { target: 'yes' }, at = Date.UTC(2026, 11, 18, 10, 35), tp = state => ({ proof, state, lock: { locked: false, waitsFor: 0 }, checkIns: [] });
  const card = recs => {
    const body = `Done when\n${recs.map((_, i) => `- Line ${i + 1}`).join('\n')}\n`;
    const by = byOf([T('P', null, 'ready', { body, lines: recs.map((r, i) => ({ line: i + 1, text: `Line ${i + 1}`, ...r })) })]);
    return cardHtml(cardModel(by.P, by)).match(/<div class="oc-tt">P<\/div>(<div class="oc-pw">[\s\S]*?<\/div>)?/)[1] ?? null;
  };
  const plain = { state: 'not met' }, waiting = { proof, typedProof: tp('waiting'), nextCheck: at }, met = { state: 'met', proof, typedProof: tp('met'), nextCheck: null };
  assert.equal(card([plain, waiting, { proof, mark: null, nextCheck: at + 3600e3 }, met]),
    '<div class="oc-pw">2 of 4 lines wait for proof · next check Dec 18, 5:35 AM</div>', 'waiting only: no failed count, the soonest check');
  assert.equal(card([plain, waiting, { proof, typedProof: tp('not met'), nextCheck: null }, met]),
    '<div class="oc-pw">2 of 4 lines wait for proof · <b>1 not met</b> · next check Dec 18, 5:35 AM</div>', 'one not met: its count in red');
  assert.equal(card([{ proof, typedProof: tp('waiting') }, plain]), '<div class="oc-pw">1 of 2 lines waits for proof</div>', 'no check due: no time');
  const placed = (hereLine, recs) => { const body = 'Done when\n- Line 1\n'; const by = byOf([T('P', null, 'ready', { body, hereLine, lines: recs })]); return cardHtml(cardModel(by.P, by)).match(/<div class="oc-pw">[\s\S]*?<\/div>/)?.[0] ?? null; };
  const wl = [{ line: 1, text: 'Line 1', proof, typedProof: tp('waiting') }];
  assert.equal(placed({ job: 'proof-check', place: 3 }, wl), '<div class="oc-pw">1 of 1 lines waits for proof · Proof check is #3 in line</div>', 'a proof check in line says its place');
  assert.equal(placed({ job: 'review', place: 3 }, wl), '<div class="oc-pw">1 of 1 lines waits for proof</div>', 'a review place is not a proof check place');
  assert.equal(placed(undefined, wl), '<div class="oc-pw">1 of 1 lines waits for proof</div>', 'no field: as before');
  assert.equal(card([plain, met, met]), null, 'all proof lines met: no line');
  assert.equal(card([plain, { state: 'met' }]), null, 'no line needs proof: no line');
  assert.match(readFileSync(new URL('../web/card.css', import.meta.url), 'utf8'), /\.oc-pw b \{ color:var\(--bad-text\)/, 'the not met count is red');
});

test('a card with a line that waits for proof shows its lines without a hover, whatever its tickets do', () => {
  const proof = { target: 'yes' }, line = state => ({ line: 1, text: 'a', state: state === 'met' ? 'met' : 'not met', proof, typedProof: { proof, state, lock: { locked: false, waitsFor: 0 }, checkIns: [] } });
  const open = (state, ...stages) => {
    const by = byOf([T('P', null, 'ready', { body: 'Done when\n- a\n', lines: [line(state)] }), ...stages.map((s, i) => T(`K${i}`, 'P', s))]);
    return / ci[ "]/.test(cardHtml(cardModel(by.P, by)).match(/class="oc[^"]*"/)[0]);
  };
  for (const stages of [[], ['ready'], ['waiting'], ['done', 'ready'], ['done']]) assert.equal(open('waiting', ...stages), true, `waiting, tickets: ${stages}`);
  assert.equal(open('not met', 'ready'), true, 'a proof not met is still in proof');
  assert.equal(open('met', 'ready'), false, 'every proof met: shut until the hover');
});

test('a child outcome with no tickets reads Not filed, or is a muted row whose hover names the line it waits on', () => {
  const body = 'Done when\n- **Schema** · the schema is set\n- **Import** · the import runs\n';
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }),
    T('Free', 'P', 'ready', { body, lines: [{ line: 1, state: 'not met', text: 'the schema is set' }, { line: 2, state: 'not met', text: 'the import runs' }] }),
    T('Later', 'P', 'ready', { body, lines: [{ line: 1, state: 'met', text: '**Schema** · the schema is set' }, { line: 2, state: 'not met', waits: [1], text: 'the import runs' }] }),
    T('f', 'Free', 'stopped', { intent: 'cancelled' }), T('l', 'Later', 'stopped', { intent: 'cancelled' })]; // a cancelled ticket is no ticket
  const by = byOf(ts), m = cardModel(by.P, by), html = cardHtml(m);
  const kid = id => m.kids.find(k => k.id === id);
  assert.deepEqual([kid('Free').word, kid('Free').after ?? null], ['Not filed', null]);
  assert.deepEqual([kid('Later').word, kid('Later').after], [null, 'After Schema'], 'the same words a waiting line uses');
  const row = id => html.split('<div class="oc-kid').slice(1).find(r => r.includes(`data-kid-id="${id}"`));
  assert.match(row('Later'), /^ wait"[^>]*data-why/, 'a muted row that takes a hover');
  assert.match(row('Later'), /<span class="oc-tip"><span class="n">Not started<\/span><span class="wt">After Schema<\/span><\/span>/);
  assert.doesNotMatch(row('Free'), /data-why|oc-tip/);
  assert.doesNotMatch(html, /No ticket yet/);
});

test('a met proof icon is bright, a pending one is dim, locked and red stay apart', () => {
  const css = readFileSync(new URL('../web/card.css', import.meta.url), 'utf8');
  const color = sel => css.match(new RegExp('^' + sel.replace(/\./g, '\\.') + ' \\{[^}]*?color:(var\\(--[a-z-]+\\))', 'm'))?.[1];
  assert.equal(color('.oc-fp'), 'var(--faint)', 'pending is dim');
  assert.equal(color('.oc-fp.fp-ok'), 'var(--text)', 'met is bright');
  assert.equal(color('.oc-fp.fp-lock'), 'var(--edge)');
  assert.equal(color('.oc-fp.fp-bad'), 'var(--bg)');
  assert.equal(new Set([color('.oc-fp'), color('.oc-fp.fp-ok'), color('.oc-fp.fp-lock')]).size, 3);
});
