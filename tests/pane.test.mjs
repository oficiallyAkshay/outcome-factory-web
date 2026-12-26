// The new ticket pane: for each state, its sentence, result and action come from the record; they follow the record; they fit 420 x 800.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { paneModel, stateOf, STATES, BUDGET } from '../web/model/pane.js';
import { paneHtml, paneOn } from '../web/views/pane.js';

const NOW = 1e12, T = (id, extra = {}) => ({ id, title: `Title of ${id}`, stage: 'ready', body: '', entries: [], runs: [], blockers: [], ...extra });
const Q = (round, text = 'Which one?') => ({ kind: 'question', round, at: round, body: { text, choices: [{ label: 'Yes' }] } });
const A = round => ({ kind: 'answer', round, at: round + 1, body: { text: 'Yes' } });
const pic = { kind: 'attachment', body: { name: 'after.png', hash: 'abc123' } };
const ci = { pr: 7, url: 'https://example.test/pr/7', state: 'merged', checks: [] };
const opts = (extra = {}) => ({ now: NOW, ctx: { byId: {} }, ...extra });

const cases = {
  new: [T('A-1', { job: 'build' }), { ctx: { byId: {}, next: [{ ticket: 'A-1', lane: 'main' }] } }, /Starts next in main/, 'note'],
  running: [T('A-1', { stage: 'running', runs: [{ id: 'r1', state: 'running', started: NOW - 5 * 60e3, lane: 'main' }] }), {}, /Running in main, started 5 min ago/, 'note'],
  sign: [T('A-1', { parent: 'O-1' }), { ctx: { byId: { 'O-1': { id: 'O-1', signed: true } } } }, /stop sign on O-1 holds it/, 'sign'],
  held: [T('A-1', { stage: 'held', blockers: ['B-1'] }), { ctx: { byId: { 'B-1': { id: 'B-1', stage: 'running' } } } }, /waits on B-1 \(running\)/, 'note'],
  asking: [T('A-1', { stage: 'waiting', entries: [Q(1, 'Ship it today?')] }), {}, /Question 1: Ship it today\?/, 'answer'],
  failed: [T('A-1', { stage: 'stopped', entries: [{ kind: 'finding', body: { step: 'build', state: 'failed', error: 'tests are red\nmore' } }] }), {}, /A step failed: tests are red/, 'redo'],
  done: [T('A-1', { stage: 'done', entries: [{ kind: 'result', body: { summary: 'Added the export button. Tests pass.' } }, pic] }), { ci }, /^Added the export button\.$/, 'open'],
  cancelled: [T('A-1', { stage: 'stopped', intent: 'cancelled' }), {}, /Closed on the tracker/, null],
};

for (const [name, [d, extra, say, act]] of Object.entries(cases)) {
  test(`state ${name}: sentence, result and action come from the record`, () => {
    const o = opts(extra), m = paneModel(d, o);
    assert.equal(m.state, name);
    assert.match(m.sentence, say);
    assert.equal(m.action?.kind ?? null, act);
    const h = paneHtml(d, o);
    assert.match(h, new RegExp(`data-state="${name}"`));
    assert.match(h, /Title of A-1/);
    if (act === 'answer') assert.match(h, /href="#\/needs\/A-1"/);
    if (act === 'sign') assert.match(h, /data-act="opause:O-1:off"/);
    if (act === 'redo') assert.match(h.split('p2-more')[0], /data-act="redo"/);
    if (act === 'note') assert.match(h.split('p2-more')[0], /data-act="note"/);
    if (name === 'cancelled') assert.doesNotMatch(h.split('p2-more')[0], /<form|<button|class="btn/, 'no control shows');
    if (name === 'done') {
      assert.match(h.split('p2-more')[0], /<img class="p2-pic oimg" src="[^"]*abc123/);
      assert.match(h, /href="[^"]*abc123[^"]*"[^>]*>Open the result/);
    }
  });
}
test('all eight states are covered', () => assert.deepEqual(Object.keys(cases).sort(), [...STATES].sort()));

test('done with no picture opens its pull request; with neither, the pane says the result is missing', () => {
  const d = T('A-1', { stage: 'done', entries: [{ kind: 'result', body: { text: 'Fixed.' } }] });
  const m = paneModel(d, opts({ ci }));
  assert.deepEqual([m.action.kind, m.action.label, m.action.href], ['open', 'Open the pull request', ci.url]);
  const none = paneModel(T('A-1', { stage: 'done' }), opts());
  assert.match(none.sentence, /holds no result/);
  assert.equal(none.action, null);
});
test('failed with no recorded cause says so; it never invents one', () => {
  assert.match(paneModel(T('A-1', { stage: 'stopped' }), opts()).sentence, /holds no cause/);
});
test('the pane never shows an empty heading', () => {
  for (const [d, extra] of Object.values(cases).map(c => [c[0], c[1]])) assert.doesNotMatch(paneHtml(d, opts(extra)), /<(h\d|summary|div class="lab")[^>]*>\s*<\//);
});

test('the sentence, result and action change when the record changes while the pane is open', () => {
  const asking = T('A-1', { stage: 'waiting', entries: [Q(1, 'Ship it?')] });
  const before = paneHtml(asking, opts());
  const answered = T('A-1', { stage: 'running', entries: [Q(1, 'Ship it?'), A(1)], runs: [{ id: 'r2', state: 'running', started: NOW - 60e3 }] });
  const mid = paneHtml(answered, opts());
  const done = T('A-1', { stage: 'done', entries: [...answered.entries, { kind: 'result', body: { summary: 'Shipped.' } }, pic] });
  const after = paneHtml(done, opts());
  for (const [h, s] of [[before, 'asking'], [mid, 'running'], [after, 'done']]) assert.match(h, new RegExp(`data-state="${s}"`));
  assert.match(before, /Answer question 1/); assert.match(mid.split('p2-more')[0], /data-act="note"/); assert.match(after, /Open the result/);
  assert.match(after, /Shipped\./); assert.doesNotMatch(after.split('p2-more')[0], /Ship it/);
});

test('with two open questions the oldest is the action and the others are counted', () => {
  const d = T('A-1', { stage: 'waiting', entries: [Q(1, 'First one?'), Q(2, 'Second one?'), Q(3, 'Third one?')] });
  const m = paneModel(d, opts());
  assert.match(m.sentence, /Question 1: First one\?/);
  assert.match(m.action.label, /question 1/);
  assert.equal(m.others, 2);
  const h = paneHtml(d, opts());
  assert.match(h, /2 more open questions/);
  assert.doesNotMatch(h.split('p2-more')[0], /Second one/);
});

test('each fact shows once: the state is not repeated below, a pull request that is the action is not also a line', () => {
  const h = paneHtml(T('A-1', { stage: 'done', entries: [{ kind: 'result', body: { summary: 'Fixed.' } }] }), opts({ ci }));
  assert.equal((h.match(/Open the pull request/g) ?? []).length, 1);
  assert.equal((h.match(/Done/g) ?? []).length, 1);
});

test('the first screen fits 420 x 800 with no scroll: every part is capped, and the caps add up to under 800', () => {
  const sum = Object.values(BUDGET).reduce((a, b) => a + b, 0);
  assert.ok(sum <= 800, `budget ${sum}`);
  const css = readFileSync(new URL('../web/pane.css', import.meta.url), 'utf8');
  const cap = (sel, px) => assert.match(css, new RegExp(`${sel.replace('.', '\\.')}[^}]*max-height:${px}px`), `${sel} capped at ${px}px`);
  cap('.pane2 .p2-h', BUDGET.head); cap('.pane2 .p2-state', BUDGET.state); cap('.pane2 .p2-say', BUDGET.sentence);
  cap('.pane2 .p2-res', BUDGET.result); cap('.pane2 .p2-act', BUDGET.action); cap('.pane2 .p2-part > summary', BUDGET.more / 4);
  // Nothing past the action is in the first screen: the rest sits inside the closed "More".
  for (const [d, extra] of Object.values(cases).map(c => [c[0], c[1]])) {
    const h = paneHtml(d, opts(extra));
    const after = h.split('class="p2-act"')[1];
    assert.match(after, /^[\s\S]*<div class="p2-more"><details class="p2-part" name="p2" data-part="brief"><summary>Brief<\/summary>/);
    assert.doesNotMatch(after.split('<details')[0], /class="(brief|cyc|tv-qa)"/);
    assert.doesNotMatch(h, /<details class="p2-part"[^>]* open/);
  }
});

test('the pane is open only at its preview address', () => {
  assert.equal(paneOn('?pane=new'), true);
  assert.equal(paneOn(''), false);
  assert.equal(paneOn('?pane=old'), false);
  assert.equal(stateOf(T('A-1'), {}), 'new');
});

// ---- The three parts below the first screen ----------------------------------------------------------------

const asked = (round, text, extra = {}) => ({ kind: 'question', round, at: round * 1000, body: { text, choices: [{ label: 'Option red' }, { label: 'Option blue' }], attachments: [{ name: `shot${round}.png`, hash: `qh${round}` }], ...extra } });
const said = (round, text) => ({ kind: 'answer', round, at: round * 1000 + 500, body: { text } });
const body = '## Goal\nShow the thing.\n\n## Done when\n- [ ] First line holds\n- [ ] Second line holds\n';
const rich = () => T('A-1', { stage: 'done', body, entries: [
  asked(1, 'Which colour?'), said(1, 'Option red answer'), asked(2, 'Which size?'), said(2, 'Option blue answer'),
  { kind: 'stage', at: 3000, body: { stage: 'running' } }, { kind: 'stage', at: 4000, body: { stage: 'done' } }, { kind: 'note', at: 3500, body: { text: 'Please keep it small' } },
  { kind: 'proof', at: 3600, body: { step: 'forge-step', turns: 9, costUsd: 4.56, model: 'claude-test-model-9' } },
  { kind: 'instruction', at: 3700, body: { text: 'AGENT-ONLY-INSTRUCTION do the thing' } },
  { kind: 'result', body: { summary: 'Shipped it.' } }, pic, { kind: 'attachment', body: { name: 'extra.png', hash: 'loose9' } }],
  runs: [{ id: 'r1', state: 'done', started: 2000, ended: 3000, lane: 'main', model: 'claude-test-model-9', cost: 7.77 }] });

test('a done ticket with two answered questions and pictures shows both answers and every picture, with no open question', () => {
  const h = paneHtml(rich(), opts());
  for (const t of ['Option red answer', 'Option blue answer', 'Which colour?', 'Which size?']) assert.match(h, new RegExp(t));
  for (const hash of ['qh1', 'qh2', 'abc123', 'loose9']) assert.match(h, new RegExp(`/api/blobs/${hash}`), hash);
  assert.doesNotMatch(h, /Answer question|data-state="asking"/);
  assert.match(h, /class="oimg"/, 'pictures open large through the shared zoom');
});
test('the brief with its Done when, the decisions and the history each open in one click, and the other options only when opened', () => {
  const h = paneHtml(rich(), opts());
  for (const part of ['brief', 'decisions', 'history']) assert.match(h, new RegExp(`<details class="p2-part" name="p2" data-part="${part}"><summary>`));
  assert.match(h, /First line holds/); assert.match(h, /Second line holds/);
  assert.match(h, /<details class="p2-opts"><summary>Other options<\/summary>/);
  assert.match(h, /Change the answer/); assert.match(h, /data-act="redo"/); assert.match(h, /data-act="redo:round:1"/);
  const hist = h.split('data-part="history"')[1];
  assert.match(hist, /Note: Please keep it small/); assert.match(hist, /A run in main ended: finished/);
});
test('no agent instruction, step name, model name or cost is in the pane', () => {
  for (const d of [rich(), T('A-2', { stage: 'stopped', entries: [{ kind: 'finding', body: { step: 'forge-step', error: 'boom' } }] })]) {
    const h = paneHtml(d, opts());
    assert.doesNotMatch(h, /AGENT-ONLY-INSTRUCTION|forge-step|claude-test-model|4\.56|7\.77|\$\d/);
  }
});
test('no fact of the first screen shows again below it: state, date and answer', () => {
  const run = T('A-1', { stage: 'running', entries: [{ kind: 'stage', at: NOW - 60e3, body: { stage: 'running' } }], runs: [{ id: 'r1', state: 'running', started: NOW - 5 * 60e3, lane: 'main' }] });
  const [first, below] = paneHtml(run, opts()).split('class="p2-more"');
  assert.match(first, /Running in main, started 5 min ago/);
  assert.doesNotMatch(below, /Running|min ago|Moved to running/);
  const h = paneHtml(rich(), opts());
  assert.equal((h.match(/Option red answer/g) ?? []).length, 1);
  assert.equal((h.match(/Shipped it\./g) ?? []).length, 1);
  assert.doesNotMatch(h.split('data-part="history"')[1], /Moved to done/);
  assert.equal((h.match(/\/api\/blobs\/abc123/g) ?? []).length >= 1, true);
});
test('a part the record lacks says what is missing, and no heading is empty', () => {
  const h = paneHtml(T('A-1', { stage: 'done' }), opts());
  assert.match(h, /holds no brief/); assert.match(h, /No question has been answered/); assert.match(h, /holds no events/);
});
test('redo and a note stay one click away in every state but cancelled', () => {
  for (const [name, [d, extra]] of Object.entries(cases)) {
    const h = paneHtml(d, opts(extra));
    if (name === 'cancelled') { assert.doesNotMatch(h, /data-act="(redo|note)"/); continue; }
    assert.match(h, /data-act="redo"/, name);
    if (name !== 'done') assert.match(h, /data-act="note"/, name);
  }
});

test('a waiting ticket says it is on hold, in words from its reason, and names no workstream', () => {
  const whys = [{ code: 'step-wait', step: 'merged', error: 'CI is running' }, { code: 'wait-check' }, { code: 'answer-in' }, { code: 'answer-paused' }, { code: 'explain', text: 'Waiting for the rate limit.' }, null];
  for (const why of whys) {
    const m = paneModel(T('X-1', { stage: 'waiting', job: 'build' }), opts({ why }));
    assert.equal(m.state, 'held', JSON.stringify(why));
    assert.notEqual(m.sentence, 'It has not started.');
    assert.ok(!/workstream/i.test(m.sentence), m.sentence);
  }
  assert.match(paneModel(T('X-1', { stage: 'waiting' }), opts({ why: { code: 'step-wait', step: 'merged', error: 'CI is running' } })).sentence, /merged step waits on a check: CI is running/);
  assert.match(paneModel(T('X-1', { stage: 'waiting' }), opts()).sentence, /check the engine is running/);
  assert.equal(paneModel(T('X-1', { stage: 'waiting', entries: [Q(1)] }), opts()).state, 'asking');
});

test('a running ticket names its current step in plain words', () => {
  const run = { state: 'running', lane: 'OF-System', started: NOW - 5 * 60000, ended: null };
  assert.match(paneModel(T('X-1', { stage: 'running', runs: [run], now: { step: 'build/make' } }), opts()).sentence, /^Making the change in OF-System, started 5 min ago/);
  assert.match(paneModel(T('X-1', { stage: 'running', runs: [run], now: { label: 'Reading the ticket' } }), opts()).sentence, /^Reading the ticket in OF-System/);
});

test('a past question shows the option picked and the note apart, never empty quotes', () => {
  const dec = (extra, ans) => paneHtml(T('A-1', { stage: 'done', body, entries: [asked(1, 'Which font?', { choices: [{ label: 'Sans' }, { label: 'Serif' }, { label: 'Revise it' }] }), { kind: 'answer', round: 1, at: 1500, body: { round: 1, ...ans } }] }), opts()).split('data-part="decisions"')[1];
  const a = dec({}, { choice: 'Sans', text: '' });
  assert.match(a, /You picked:<\/span> Sans/); assert.doesNotMatch(a, /“”/); assert.doesNotMatch(a, /Your answer:/);
  const b = dec({}, { choice: 'Revise it', text: 'Keep the fonts on our own server.' });
  assert.match(b, /You picked:<\/span> Revise it/); assert.match(b, /“Keep the fonts on our own server\.”/);
  const c = dec({}, { choice: null, text: 'Sans, Serif' });
  assert.match(c, /You picked:<\/span> Sans, Serif/); assert.doesNotMatch(c, /“/);
  const d = dec({}, { choice: null, text: 'Words that are no label' });
  assert.match(d, /Your answer:<\/span> “Words that are no label”/);
});

test('a running ticket with no live run is on hold and says why, in the card\'s words', () => {
  const d = T('X-1', { stage: 'running', runs: [] });
  const m = paneModel(d, opts());
  assert.equal(m.state, 'held');
  assert.equal(m.sentence, 'No job runs it now.');
  const slot = paneModel(d, opts({ ctx: { byId: {}, slotWait: () => 'All 4 of the factory’s slots are in use' } }));
  assert.equal(slot.sentence, 'All 4 of the factory’s slots are in use.');
  assert.doesNotMatch(slot.sentence, /run is going/i);
});

test('the running sentence reads the step from the board row first, so a step change shows', () => {
  const run = { state: 'running', lane: 'OF-System', started: NOW - 5 * 60000, ended: null };
  const d = T('X-1', { stage: 'running', runs: [run], now: { step: 'build/make' } });
  const byId = { 'X-1': { id: 'X-1', now: { label: 'Reading the ticket' } } };
  assert.match(paneModel(d, opts({ ctx: { byId } })).sentence, /^Reading the ticket in OF-System/);
  assert.match(paneModel(d, opts()).sentence, /^Making the change in OF-System/);
});

test('a done ticket with no result says its merged pull request title, else its last run end', () => {
  const merged = { pr: 7, url: 'u', state: 'merged', title: 'Add the export button', checks: [] };
  assert.match(paneModel(T('X-1', { stage: 'done' }), opts({ ci: merged })).sentence, /^Merged as pull request #7: Add the export button\./);
  const run = { state: 'done', started: NOW - 3600e3, ended: NOW - 60e3 };
  const m = paneModel(T('X-1', { stage: 'done', runs: [run] }), opts());
  assert.match(m.sentence, /last run ended/i);
  assert.doesNotMatch(m.sentence, /holds no result/);
  assert.match(paneModel(T('X-1', { stage: 'done' }), opts()).sentence, /holds no result/);
});

test('a done ticket shows its stored proof result and its newest run, whatever order the runs come in', () => {
  const entries = [{ kind: 'proof', at: 1, body: { text: 'Merged pull request #215: Jump physics.' } }];
  const old = { state: 'done', started: NOW - 9e6, ended: NOW - 8e6 }, fresh = { state: 'done', started: NOW - 4e6, ended: NOW - 3e6 };
  assert.equal(paneModel(T('X-1', { stage: 'done', entries, runs: [fresh, old] }), opts()).sentence, 'Merged pull request #215: Jump physics.');
  const failed = { state: 'failed', started: NOW - 2e8, ended: NOW - 1.1e8 }, fin = { state: 'done', started: NOW - 1e8, ended: NOW - 1e8 + 1 };
  assert.match(paneModel(T('X-1', { stage: 'done', runs: [failed, fin] }), opts()).sentence, /finished/i);
  const lateFail = { state: 'failed', started: NOW - 5e6, ended: NOW - 4e6 };
  assert.match(paneModel(T('X-1', { stage: 'stopped', runs: [lateFail, fin] }), opts()).sentence, /last run ended: failed/i);
});

test('a pull request shows only on a done ticket; a key tag never reads in a sentence', () => {
  const asking = paneModel(T('A-1', { stage: 'waiting', entries: [Q(1, 'Drop the blocker B-1 "Build it [some-key-words] [other-key-tag]", or wait?')] }), opts({ ci }));
  assert.equal(asking.pr, null);
  assert.doesNotMatch(asking.sentence, /\[some-key-words\]|\[other-key-tag\]/);
  assert.match(asking.sentence, /Build it", or wait\?/);
  assert.equal(paneModel(T('A-1', { stage: 'done' }), opts({ ci })).pr?.pr, 7);
});

test('a held or waiting ticket says a whole sentence, with a capital and a full stop', () => {
  const m = paneModel(T('A-1', { stage: 'waiting' }), opts({ why: { tone: 'neutral', text: 'waits for checks on pull request 63' } }));
  assert.equal(m.sentence, 'Waits for checks on pull request 63.');
});

test('the section below names the controls it holds', () => {
  const html = (d, o = {}) => paneHtml(d, opts(o));
  assert.match(html(T('A-1', { stage: 'done', entries: [{ kind: 'result', body: { summary: 'Done it.' } }] })), /<summary>Redo<\/summary>/);
  assert.match(html(T('A-1', { stage: 'stopped' })), /<summary>Add a note<\/summary>/);
  assert.match(html(T('A-1', { stage: 'waiting', entries: [Q(1)] })), /<summary>Redo or add a note<\/summary>/);
});

test('a question keeps its second sentence; a done ticket with no result names the missing result first', () => {
  const q = paneModel(T('A-1', { stage: 'waiting', entries: [Q(1, 'Ship it today? Say yes to ship, no to wait.')] }), opts());
  assert.match(q.sentence, /Say yes to ship, no to wait\.$/);
  const d = paneModel(T('A-1', { stage: 'done', runs: [{ id: 'r', state: 'done', started: NOW - 9e5, ended: NOW - 6e5 }] }), opts());
  assert.match(d.sentence, /^The record holds no written result\. The last run ended/);
});

test('a blocker is named in plain stage words; a stop sign shows on a ticket that also asks', () => {
  const h = paneModel(T('A-1', { stage: 'held', blockers: ['B-1'] }), { ...opts(), ctx: { byId: { 'B-1': { id: 'B-1', stage: 'stopped' } } } });
  assert.doesNotMatch(h.sentence, /\(stopped\)/);
  const a = paneModel(T('A-1', { stage: 'waiting', parent: 'O-1', entries: [Q(1, 'Ship it today?')] }), { ...opts(), ctx: { byId: { 'O-1': { id: 'O-1', signed: true } } } });
  assert.equal(a.state, 'asking');
  assert.match(a.sentence, /Your stop sign also holds it\.$/);
});

test('a ticket the engine says waits is on hold; a long question never ends in an ellipsis and a full stop', () => {
  const m = paneModel(T('A-1', { stage: 'ready', job: 'build' }), opts({ why: { tone: 'warn', text: 'Waits for 2 open child tickets.' } }));
  assert.equal(m.state, 'held');
  assert.equal(m.action.kind, 'note');
  const q = paneModel(T('A-1', { stage: 'waiting', entries: [Q(1, `Should we ${'really '.repeat(60)}go?`)] }), opts());
  assert.doesNotMatch(q.sentence, /…\.$/);
});

test('the count of other open questions shows only on a ticket that asks', () => {
  const two = [Q(1), Q(2)];
  assert.equal(paneModel(T('A-1', { stage: 'stopped', entries: two }), opts()).others, 0);
  assert.equal(paneModel(T('A-1', { stage: 'waiting', entries: two }), opts()).others, 1);
});

test('the history leaves out a failure the first screen already says', () => {
  const d = T('A-1', { stage: 'stopped', entries: [{ kind: 'finding', at: 5, body: { state: 'failed', error: 'tests are red' } }] });
  const m = paneModel(d, opts());
  assert.match(m.sentence, /tests are red/);
  assert.doesNotMatch(paneHtml(d, opts()).split('data-part="history"')[1], /tests are red/);
});

test('more open questions have their own row, named by their count', () => {
  const h = paneHtml(T('A-1', { stage: 'waiting', entries: [Q(1), Q(2), Q(3)] }), opts());
  assert.match(h, /<summary>2 more open questions<\/summary>/);
});
