// The question box answers every kind an agent can ask (the graph card study): pick one, pick several, write, compare pictures,
// watch a video, pick from links. These tests pin the payload each kind sends to POST /api/tickets/:id/answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answerFor, multiState, readable, togglePick, kindOf, manyQ, answerOptions, fileKind, attachments, pictureOf, options } from '../web/model/questions.js';
import { askNodeHtml, qMedia } from '../web/views/question.js';

const Q = (body, round = 3) => ({ round, body: { text: 'Which?', ...body } });
const ask = q => ({ t: { id: 'X-1', title: 'a ticket' }, q });

// The engine reads a pick of several like this (src/picks.mjs picksOf): split on , ; and newlines, each piece a label or nothing.
const NONE = 'None of these', ELSE = 'Something else';
function engineReads(q, a) {
  const labels = q.body.choices.map(c => (typeof c === 'string' ? c : c.label));
  const find = v => labels.find(l => l.toLowerCase() === String(v ?? '').toLowerCase().trim());
  const tokens = [a.choice, a.text].flatMap(v => String(v ?? '').split(/[;\n,]+/)).map(find).filter(Boolean);
  if (tokens.includes(NONE)) return { keys: [], other: '' };
  return { keys: [...new Set(tokens.filter(l => l !== ELSE))], other: tokens.includes(ELSE) ? String(a.text ?? '').replace(new RegExp(ELSE, 'ig'), '').trim() : '' };
}

test('pick one: the label is the choice and the words are the note; the suggestion stands until another is picked', () => {
  const q = Q({ choices: [{ label: 'Round' }, { label: 'Square' }], suggestion: 'Square' });
  assert.deepEqual(answerFor(q, undefined, '').body, { round: 3, choice: 'Square', text: '' });
  assert.deepEqual(answerFor(q, 'A', 'with a border').body, { round: 3, choice: 'Round', text: 'with a border' });
  assert.equal(answerFor(Q({ choices: ['Yes', 'No'] }), undefined, '').error, 'pick-one');
});

test('pick one: Something else asks for written text and answers with text only', () => {
  const q = Q({ choices: ['Yes', 'No'] });
  const other = answerOptions(q).at(-1);
  assert.equal(answerFor(q, other.key, '').error, 'write-answer');
  assert.deepEqual(answerFor(q, other.key, 'maybe later').body, { round: 3, choice: null, text: 'maybe later' });
  // a question that offers its own Something else is not given a second one, and its label stays a choice of the engine
  const own = Q({ choices: ['Yes', ELSE] });
  assert.equal(answerOptions(own).filter(o => o.label === ELSE).length, 1);
  assert.equal(answerFor(own, 'B', '').error, 'write-answer');
  assert.deepEqual(answerFor(own, 'B', 'a third way').body, { round: 3, choice: ELSE, text: 'a third way' });
});

test('pick several: the labels go comma-joined in text with choice null, a note on its own line, and the engine reads exactly them', () => {
  const q = Q({ multi: true, suggestion: 'shell-call', choices: [{ label: 'shell-call' }, { label: 'token-in-log' }, { label: 'long-functions' }, { label: NONE }, { label: ELSE }] });
  const made = answerFor(q, ['A', 'C'], 'the second is style only');
  assert.deepEqual(made.body, { round: 3, choice: null, text: 'shell-call, long-functions\nthe second is style only' });
  assert.deepEqual(engineReads(q, made.body), { keys: ['shell-call', 'long-functions'], other: '' });
  assert.equal(answerFor(q, [], '').error, 'pick-many');
  // untouched, the suggested ones stand (the study); a click then adds to them
  assert.deepEqual(answerFor(q, undefined, '').body.text, 'shell-call');
  assert.deepEqual(togglePick(q, undefined, 'B'), ['A', 'B']);
  assert.deepEqual(togglePick(q, undefined, 'A'), []);
  assert.match(askNodeHtml(ask(q), {}), /aria-checked="true"[^>]*class="op many pick"/);
});

test('pick several: None of these stands alone, and Something else needs written text that the engine files', () => {
  const q = Q({ multi: true, choices: [{ label: 'a-one' }, { label: 'b-two' }, { label: NONE }, { label: ELSE }] });
  assert.deepEqual(togglePick(q, ['A', 'B'], 'C'), ['C']);
  assert.deepEqual(togglePick(q, ['C'], 'A'), ['A']);
  assert.deepEqual(togglePick(q, ['A'], 'B'), ['A', 'B']);
  assert.deepEqual(togglePick(q, ['A', 'B'], 'A'), ['B']);
  assert.deepEqual(answerFor(q, ['A', 'C'], '').body.text, NONE);
  assert.equal(answerFor(q, ['D'], '').error, 'write-instead');
  const e = answerFor(q, ['D'], 'file the docs fix').body;
  assert.equal(e.choice, null);
  assert.equal(engineReads(q, e).other, 'file the docs fix'.length ? engineReads(q, e).other : '');
  assert.match(engineReads(q, e).other, /file the docs fix/);
});

test('pick one: a click holds one key', () => {
  assert.equal(togglePick(Q({ choices: ['A1', 'B1'] }), 'A', 'B'), 'B');
});

test('write: a question with no choices takes only words, and its box opens the text field at once', () => {
  const q = Q({ text: 'What should the post say first?' });
  assert.equal(kindOf(q), 'text');
  assert.equal(answerFor(q, undefined, '').error, 'write-answer');
  assert.deepEqual(answerFor(q, undefined, '  Hello  ').body, { round: 3, choice: null, text: 'Hello' });
  const html = askNodeHtml(ask(q), {});
  assert.doesNotMatch(html, /<textarea[^>]* hidden/);
  assert.doesNotMatch(html, /gnote:/);
  assert.match(html, /data-kind="text"/);
});

test('kinds: pick one, pick several, links, write, video', () => {
  assert.equal(kindOf(Q({ choices: ['A1', 'B1'] })), 'single');
  assert.equal(kindOf(Q({ multi: true, choices: ['A1'] })), 'multi');
  assert.equal(kindOf(Q({ kind: 'multi', choices: ['A1'] })), 'multi');
  assert.equal(kindOf(Q({ kind: 'links', choices: [{ label: 'Docs', url: 'https://example.com/' }] })), 'links');
  assert.equal(manyQ(Q({ kind: 'links', choices: ['x'] })), true);
  assert.equal(kindOf(Q({ choices: ['Ship', 'Fix'], attachments: [{ hash: 'h', name: 'demo.mp4', type: 'application/octet-stream' }] })), 'video');
});

test('pick from links: each link opens on its own, never picks, and only web addresses are links', () => {
  const q = Q({ kind: 'links', choices: [{ label: 'Docs', url: 'https://example.com/docs' }, { label: 'Bad', url: 'javascript:alert(1)' }, { label: 'Log' }] });
  assert.deepEqual(options(q).map(o => o.url ?? null), ['https://example.com/docs', null, null]);
  const html = askNodeHtml(ask(q), { pick: ['A'] });
  assert.match(html, /role="checkbox"/);
  assert.equal((html.match(/class="lnk2"/g) ?? []).length, 1);
  assert.match(html, /href="https:\/\/example\.com\/docs" target="_blank" rel="noopener" data-stop/);
  assert.doesNotMatch(html, /javascript:/);
  assert.deepEqual(answerFor(q, ['A', 'C'], '').body, { round: 3, choice: null, text: 'Docs, Log' });
});

test('video: a file the engine stores with no type still plays, by its name; other files are links', () => {
  assert.equal(fileKind({ name: 'demo.mp4', type: 'application/octet-stream' }), 'video');
  assert.equal(fileKind({ name: 'run.MOV' }), 'video');
  assert.equal(fileKind({ name: 'a.png', type: 'image/png' }), 'image');
  assert.equal(fileKind({ name: 'notes.pdf', type: 'application/pdf' }), 'file');
  const q = Q({ choices: ['Ship', 'Fix'], attachments: [{ hash: 'v', name: 'demo.mp4', type: 'application/octet-stream' }, { hash: 'p', name: 'notes.pdf', type: 'application/pdf' }] });
  assert.equal(attachments(q, 'http://e')[0].video, true);
  const html = qMedia(q, 'http://e');
  assert.match(html, /<video class="qvid" src="http:\/\/e\/api\/blobs\/v" controls/);
  assert.match(html, /class="qfiles"[^]*notes\.pdf/);
});

test('compare pictures: the picked option\'s picture is set against the page as it is, and the line keeps its place', () => {
  const att = [{ hash: 'b', name: 'before.png', type: 'image/png' }, { hash: 'a1', name: 'a.png', type: 'image/png' }];
  const q = Q({ choices: [{ label: 'Logo', image: 'a.png' }, { label: 'Demo', image: 'data:image/png;base64,AAAA' }, { label: 'Plain' }], attachments: att });
  const opts = options(q);
  assert.equal(pictureOf(q, 'a.png', 'http://e'), 'http://e/api/blobs/a1');
  assert.equal(pictureOf(q, 'f'.repeat(64), ''), `/api/blobs/${'f'.repeat(64)}`);
  assert.equal(pictureOf(q, 'javascript:x', ''), null);
  const html = qMedia(q, 'http://e', opts[0], 30);
  assert.match(html, /class="cmp" style="--split:30%"/);
  assert.match(html, /blobs\/b"[^>]*alt="Before"/);
  assert.match(html, /blobs\/a1"[^>]*class="aft"|class="aft"[^>]*blobs\/a1/);
  assert.match(html, /<span class="tag r">Logo<\/span>/);
  assert.doesNotMatch(html, /class="qpics"/, 'both pictures are in the compare, none again below');
  // before and after, named so, compare without any option picture
  const named = qMedia(Q({ choices: ['A1'], attachments: [{ hash: 'b', name: 'before.png', type: 'image/png' }, { hash: 'z', name: 'after.png', type: 'image/png' }] }), '');
  assert.match(named, /class="cmp"/);
  assert.match(named, /<span class="tag r">After<\/span>/);
});

test('the box sends with a button, and shows no key hints', () => {
  const html = askNodeHtml(ask(Q({ choices: ['Yes', 'No'] })), {});
  assert.match(html, /<button type="submit" class="qadd">Send answer<\/button>/);
  assert.doesNotMatch(html, /<kbd/);
  // a pick of Something else opens the written answer
  assert.doesNotMatch(askNodeHtml(ask(Q({ choices: ['Yes', 'No'] })), { pick: 'other' }), /<textarea[^>]* hidden/);
  assert.match(askNodeHtml(ask(Q({ choices: ['Yes', 'No'] })), { pick: 'A' }), /<textarea[^>]* hidden/);
});

test('a pick of several shows the engine\'s own Something else once, as the written field at the end, never as a card', () => {
  const q = Q({ multi: true, choices: [{ label: 'a-one' }, { label: NONE }, { label: ELSE }] });
  const html = askNodeHtml(ask(q), { pick: [] });
  assert.equal((html.match(/Something else/g) ?? []).length, 1);
  assert.match(html, /<textarea[^>]*placeholder="Something else"/);
  assert.match(html, /<textarea[^>]* hidden/, 'the written field opens only on Add note');
  assert.match(html, /data-act="gnote:X-1">Add note</);
});

// No key shortcut fires while the question box is open, and Esc still closes it: ctl-nav.test.mjs, decided from state.

test('an audit pick (the engine marks it with its findings) is not answered by words alone', () => {
  const q = Q({ multi: true, picks: [{ key: 'a-one', title: 'a', text: 'x' }], choices: [{ label: 'a-one' }, { label: NONE }, { label: ELSE }] });
  assert.equal(answerFor(q, [], 'some words').error, 'pick-many');
  assert.deepEqual(answerFor(q, ['A'], 'some words').body.text, 'a-one\nsome words');
});

test('the full page takes a pick of several, and lists each link beside the options', async () => {
  const { needsHtml } = await import('../web/views/question.js');
  const q = { kind: 'question', round: 1, body: { text: 'Which pages?', kind: 'links', choices: [{ label: 'Docs', url: 'https://example.com/' }, 'Log'], suggestion: 'Docs' } };
  const t = { id: 'X-1', title: 'a ticket', stage: 'waiting' };
  const html = needsHtml([{ t, q, at: 1, outcome: null }], { sel: 'X-1', detail: { 'X-1': { entries: [q] } }, pick: ['A', 'B'] });
  assert.match(html, /role="checkbox" aria-checked="true" class="op many pick" data-act="mpick:X-1:A"/);
  assert.match(html, /role="checkbox" aria-checked="true" class="op many pick" data-act="mpick:X-1:B"/);
  assert.match(html, /Open Docs/);
});

// ---- the pick-of-several list: one component on the graph's question box and the full page ----
const AUDIT = () => Q({ multi: true, picks: [{ key: 'x' }], suggestion: 'make-the-check-run', choices: [
  { label: 'make-the-check-run', description: 'Make the check run on the tree that lands.' }, { label: 'stop-the-token-leak', description: 'Stop the plugin posting its token.' },
  { label: 'show-a-failed-check' }, { label: NONE }, { label: ELSE }] });
const PAGE = async (q, pick) => { const { needsHtml } = await import('../web/views/question.js'); const t = { id: 'X-1', title: 'a ticket', stage: 'waiting' };
  return needsHtml([{ t, q, at: 1, outcome: null }], { sel: 'X-1', detail: { 'X-1': { entries: [{ kind: 'question', ...q }] } }, pick }); };

test('a multi question (flagged at the top level or in the body) is one list of checkboxes, never radios, on the box and on the page', async () => {
  for (const q of [AUDIT(), { round: 3, multi: true, body: { text: 'Which?', choices: AUDIT().body.choices } }]) {
    for (const html of [askNodeHtml(ask(q), {}), await PAGE(q, undefined)]) {
      assert.equal((html.match(/role="checkbox"/g) ?? []).length, 3, 'one checkbox per real choice');
      assert.doesNotMatch(html, /role="radio"|class="radio"|<kbd class="f"/);
      assert.doesNotMatch(html, /A · |class="tag">Suggested/);
    }
  }
  assert.match(await PAGE(AUDIT(), undefined), /Make the check run/, 'a slug label reads as words');
  assert.doesNotMatch(await PAGE(AUDIT(), undefined), /make-the-check-run</);
});

test('Select all and Select none are buttons with a live count, and a click sets every card on or off', async () => {
  const q = AUDIT();
  const html = askNodeHtml(ask(q), { pick: ['A', 'B'] });
  assert.match(html, /data-act="mall:X-1:all">Select all/);
  assert.match(html, /data-act="mall:X-1:none">Select none/);
  assert.match(html, />2 of 3 selected</);
  assert.match(await PAGE(q, []), />0 of 3 selected</);
  assert.deepEqual(multiState(q, undefined).on, ['A'], 'untouched, the suggested one stands');
  assert.deepEqual(multiState(q, multiState(q, undefined).cards.map(c => c.key)).on, ['A', 'B', 'C']);
  // The click that sets every card on or off is tested in ctl-answer.test.mjs.
});

test('None of these and Something else appear once each: neither is a card; the field and the submit button say what they do', async () => {
  const q = AUDIT();
  for (const html of [askNodeHtml(ask(q), { pick: ['A', 'B', 'C'] }), await PAGE(q, ['A', 'B', 'C'])]) {
    assert.equal((html.match(/Something else/g) ?? []).length, 1, 'the field names it once');
    assert.doesNotMatch(html, /None of these/);
    assert.doesNotMatch(html, /role="checkbox"[^>]*data-act="mpick:X-1:(D|E)"/);
    assert.match(html, /Something else to file/);
    assert.match(html, /Send 3 picks/);
    assert.doesNotMatch(html, /File \d|tickets<\/button>|title="Make the/);
  }
  assert.match(askNodeHtml(ask(q), { pick: ['A'] }), /Send 1 pick</);
  assert.match(askNodeHtml(ask(q), { pick: [] }), /None of these<\/button>/);
  assert.doesNotMatch(askNodeHtml(ask(q), { pick: ['A'] }), /The review groups your picks into tickets\./, 'no helper line under the choices');
  assert.doesNotMatch(askNodeHtml(ask(Q({ multi: true, choices: [{ label: 'a' }, { label: 'b' }] })), {}), /groups your picks/);
  assert.match(await PAGE(q, ['A', 'B']), /<button type="submit" class="qadd">Send 2 picks<\/button>/, 'one footer for the box and the page: the Send button counts, with no chip bar of its own');
});

test('multi submit keeps the wire format: labels comma-joined in text with choice null, and None of these for none', () => {
  const q = AUDIT();
  assert.deepEqual(answerFor(q, ['A', 'C'], '', true).body, { round: 3, choice: null, text: 'make-the-check-run, show-a-failed-check' });
  assert.deepEqual(answerFor(q, [], '', true).body, { round: 3, choice: null, text: NONE });
  assert.deepEqual(answerFor(q, ['A'], 'and a note', true).body.text, 'make-the-check-run\nand a note');
  assert.deepEqual(answerFor(q, [], 'one more thing', true).body, { round: 3, choice: null, text: `${ELSE}\none more thing` });
  assert.equal(answerFor(q, [], '').error, 'pick-many', 'without the file-none button nothing changes');
  // single-choice questions are as before
  assert.deepEqual(answerFor(Q({ choices: [{ label: 'Round' }, { label: 'Square' }] }), 'B', '', true).body, { round: 3, choice: 'Square', text: '' });
});

test('readable: only a slug (lowercase words joined by dashes) is turned into words', () => {
  assert.equal(readable('make-the-version-check'), 'Make the version check');
  for (const l of ['Round', 'Add a note', 'shell', 'Keep-This']) assert.equal(readable(l), l);
});

test('the ticket panel history draws a round\'s choices through the same cards', async () => {
  const { sheetHtml } = await import('../web/views/sheet.js');
  const entries = [{ kind: 'question', at: 1, body: { round: 1, text: 'Pick?', choices: [{ label: 'make-the-check-run', description: 'Make it run.' }, { label: 'other-one' }] } }, { kind: 'answer', at: 2, body: { round: 1, text: 'make-the-check-run' } }];
  const html = sheetHtml({ id: 'X-1', title: 't', stage: 'ready', entries, runs: [], blockers: [] }, { now: 10, ctx: { byId: {} } });
  assert.match(html, /class="qopts plist ro"/);
  assert.match(html, /<div role="listitem" class="op many pick">/);
  assert.doesNotMatch(html, /ropts|<li class="on">|<b>make-the/);
});

test('a tickets-table cell never carries the class of the New outcome page, whose grid layout broke the Repository, Runs and Updated columns', async () => {
  const { ticketsHtml } = await import('../web/views/outcome.js');
  const kids = [{ id: 'X-1', title: 'one', stage: 'ready', repo: 'a', updated: 1 }, { id: 'X-2', title: 'two', stage: 'ready', repo: 'b', updated: 1 }];
  const html = ticketsHtml({ kids }, { runs: [{ ticket: 'X-1', state: 'paused', started: 1, ended: 2 }], now: 10 });
  assert.match(html, /<td class="nowrap m">a<\/td>/);
  assert.doesNotMatch(html, /<td class="nw[ "]/);
  const newCss = readFileSync(new URL('../web/new.css', import.meta.url), 'utf8');
  assert.match(newCss, /^\.nw \{ display:grid/m, 'the class the cells used to carry is a grid');
  assert.match(readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /^td\.nowrap, th \{ white-space:nowrap \}/m);
});

// ---- the graph's outcome pane shows a question in place, wide, without the inbox rail ----
test('the pane: Start with the oldest is an in-place switch to the Needs you tab on that question, never a link to the Outcomes tab', async () => {
  const { overviewHtml } = await import('../web/views/outcome.js'), { outcomes } = await import('../web/model/outcomes.js');
  const T = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', updated: 1, ...extra });
  const outs = outcomes([T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('k2', 'P', 'waiting')], { now: 5, runs: [] }), o = outs.find(x => x.id === 'P');
  const byOut = Object.fromEntries(outs.map(x => [x.id, x]));
  try {
    const side = overviewHtml(o, { detail: {}, runs: [], now: 5, seen: 0, side: true, byOut });
    assert.match(side, /<a class="btn acc sm" href="#" data-act="gq:k2">Start with the oldest/);
    assert.doesNotMatch(side, /href="#\/outcomes\/P\/needs/);
    assert.match(overviewHtml(o, { detail: {}, runs: [], now: 5, seen: 0, byOut }), /href="#\/outcomes\/P\/needs\/k2">Start with the oldest/, 'the Outcomes tab keeps its link');
  } finally { /* nothing is stored */ }
  // The in-place switch is tested in ctl-graph.test.mjs.
});

test('the pane shows the question alone, without the Oldest first inbox; the Outcomes tab and the Needs page keep it', async () => {
  const { needsHtml } = await import('../web/views/question.js');
  const q = { kind: 'question', round: 1, body: { text: 'Which?', choices: ['Yes', 'No'] } }, t = { id: 'X-1', title: 'a ticket', stage: 'waiting' };
  const args = { sel: 'X-1', detail: { 'X-1': { entries: [q] } } };
  const alone = needsHtml([{ t, q, at: 1, outcome: null }], { ...args, rail: false });
  assert.doesNotMatch(alone, /class="rail inbox"|Oldest first/);
  assert.match(alone, /class="dec norail"[\s\S]*Which\?/);
  assert.match(needsHtml([{ t, q, at: 1, outcome: null }], args), /<nav class="rail inbox"[\s\S]*Oldest first/);
  assert.match(readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /\.onds \.dec\.norail \{ grid-template-columns:minmax\(0,1fr\) \}/);
});

test('the pane that shows a question opens at 80 percent on a width of its own, listed first in the resizable panes', async () => {
  const { PANES } = await import('../web/resize.js');
  assert.deepEqual(PANES[0], ['.gside.q', '--w-gside-q']);
  assert.match(readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /\.gside\.q \{ width:var\(--w-gside-q, 80%\) \}/);
  // That the pane carries the q class is tested in ctl-graph.test.mjs.
});

// After an answer the pane goes on to the next question or back to Overview: ctl-answer.test.mjs.
