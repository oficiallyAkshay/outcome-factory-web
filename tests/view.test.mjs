import { test } from 'node:test';
import assert from 'node:assert/strict';
import { graphHtml } from '../web/views/graph-chrome.js';
import { newHtml } from '../web/views/new.js';
import { ticketRow as T } from './helpers/rows.mjs';
import { sheetHtml } from '../web/views/sheet.js';
import { pausedHtml, tooOldHtml } from '../web/views/status.js';
import { needsHtml } from '../web/views/question.js';
import { setupHtml } from '../web/views/setup.js';

const count = (h, re) => (h.match(re) ?? []).length;
const now = Date.UTC(2026, 5, 15, 12);
const blank = { title: '', repo: '', ongoing: false, priority: 'normal', lines: [''], plan: [], lessons: [], limits: [] };

test('setup, new outcome and graph each carry one h1', () => {
  assert.equal(count(setupHtml({}), /<h1>/g), 1);
  assert.equal(count(newHtml(blank, {}), /<h1>/g), 1);
  const g = graphHtml({ nodes: [], links: [], columns: [] }, { filter: 'open', filters: { open: 'Open' } });
  assert.equal(count(g, /<h1[ >]/g), 1);
  assert.match(g, /<h1[^>]*>Graph<\/h1>/); // read by screen readers; the bar switch shows the word
});

test('an empty graph says so in words instead of a blank canvas', () => {
  const g = graphHtml({ nodes: [], links: [], columns: [] }, { filter: 'open', filters: { open: 'Open' } });
  assert.match(g, /class="gempty center calm" role="status"><h2>No outcomes yet</);
  assert.match(graphHtml({ nodes: [], links: [], columns: [] }, { ws: 'web' }), /No open outcomes/);
  assert.doesNotMatch(graphHtml({ nodes: [{ id: 'o1', key: 'ABC-1', kind: 'outcome', title: 'One', asks: 0, live: [] }], links: [], columns: [] }, {}), /gempty/);
});

test('the graph home: tools float over the canvas, a beacon counts what needs you, no running list beside it', () => {
  const nodes = [{ id: 'o1', key: 'ABC-1', kind: 'outcome', title: 'Outcome one', asks: 1, live: [] }, { id: 'o2', key: 'ABC-2', kind: 'outcome', title: 'Two', asks: 0, live: [] }];
  const h = graphHtml({ nodes, links: [], columns: [] }, { filter: 'open', filters: { open: 'Open' }, runsN: 0 });
  assert.match(h, /class="gfloat gtools gtitle"[^]*<b class="gt" title="All outcomes">All outcomes<\/b>/, 'the graph title sits top left');
  assert.doesNotMatch(h, /class="crumb"/, 'no way back: there is no graph inside an outcome');
  assert.match(h, /class="gfloat gcam gbar" role="toolbar"[^]*data-act="gfind"[^]*data-act="gfit"[^]*data-garr/, 'every canvas tool is in the one bar');
  assert.match(h, /role="switch" aria-checked="(true|false)" data-act="gnums"/, 'an on or off control is a switch');
  assert.doesNotMatch(h, /: on<|: off</);
  assert.doesNotMatch(h, /<h4>Running<\/h4>/, 'running work shows on its card, not in a list beside the canvas');
  const outcomes = graphHtml({ nodes: [{ id: 'o1', key: 'ABC-1', kind: 'outcome', title: 'Outcome one', asks: 1, askId: 'ABC-4', d: 0, n: 1, live: [] }, { id: 'o2', key: 'ABC-5', kind: 'outcome', title: 'Two', asks: 0, live: [] }], links: [], columns: [] }, { filter: 'open', filters: { open: 'Open' }, runsN: 0 });
  assert.match(outcomes, /1 outcome needs you/, 'and outcomes on the graph of all outcomes, never a bare number beside the question count of Home');
  assert.doesNotMatch(graphHtml({ nodes: [nodes[1]], links: [], columns: [] }, { filter: 'open', filters: { open: 'Open' } }), /gneed/, 'no beacon when nothing needs you');
  const found = graphHtml({ nodes: outcomes ? [{ id: 'o1', key: 'ABC-1', kind: 'outcome', title: 'Outcome one', live: [] }] : [], links: [], columns: [] }, { filter: 'open', filters: { open: 'Open' }, search: 'one', hits: [{ key: 'ABC-1', title: 'Outcome one' }] });
  assert.match(found, /id="g-find"[^]*data-act="gfly:ABC-1"/);
});

test('one ticket view everywhere: the id leads, every question round shows its answer with a change, and a redo; wide adds Close', () => {
  const entries = [{ kind: 'question', round: 1, at: now - 6e4, body: { text: 'Blue or red?', choices: ['Blue', 'Red'] } }, { kind: 'answer', round: 1, at: now - 3e4, body: { text: 'Blue' } }];
  const d = { id: 'ABC-9', title: 'Ticket nine', lane: 'main', stage: 'done', entries, blockers: [], runs: [] };
  const side = sheetHtml(d, { now, ctx: { byId: {} }, inList: true });
  assert.match(side, /class="id">ABC-9 · main</);
  assert.match(side, /Blue or red\?/); assert.match(side, /data-act="redo:round:1"/); assert.match(side, /data-act="redo"/);
  assert.match(side, /data-act="tmodal:open"/);
  const editing = sheetHtml(d, { now, ctx: { byId: {} }, redo: { round: 1 } });
  assert.match(editing, /Change and redo/);
  assert.match(sheetHtml(d, { now, ctx: { byId: {} }, wide: true }), /data-act="tmodal:close"/);
  assert.match(sheetHtml({ ...d, runs: [{ state: 'running', started: now - 1e3 }] }, { now, ctx: { byId: {} } }), /<button class="btn sm" disabled[^>]*>Redo</);
});

test('the running cell light is one dash tracing the cell outline, with no masked frame strip (the app WebKit view drew the strip broken)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../web/cells.css', import.meta.url), 'utf8');
  const rect = css.split('\n').find(l => l.startsWith('.c > .trace rect {'));
  assert.match(rect, /stroke-dasharray:25 75; animation:lap [\d.]+s linear infinite/);
  assert.match(css, /@keyframes lap \{ to \{ stroke-dashoffset:-100 \} \}/);
  assert.doesNotMatch(css, /steps\(|\.trace[^{]*\{[^}]*mask:/);
});

test('an engine that never answered fills the page with the error and Try again', () => {
  const h = pausedHtml({ error: 'connect <refused>' });
  assert.match(h, /<h2>Outcome Factory is not answering<\/h2>/);
  assert.match(h, /data-act="retry"/);
  assert.match(h, /every 5 seconds/);
  assert.match(h, /connect &lt;refused&gt;/);
  assert.doesNotMatch(h, /last data/);
});

test('an engine that answers with an error says so in words, with the code and never the address it read', () => {
  const h = pausedHtml({ error: 'tickets?limit=500&offset=0: HTTP 500' });
  assert.match(h, /<h2>Outcome Factory hit an error<\/h2>/);
  assert.match(h, /error 500/);
  assert.doesNotMatch(h, /limit=500|tickets\?/, 'no engine address on the page');
});

test('an error 500 reads the same on the pill and the page, and the reason shows', async () => {
  const { liveHtml } = await import('../web/views/status.js');
  const { liveLine } = await import('../web/model/status.js');
  const error = 'tickets?limit=500&offset=0: HTTP 500: database is <locked>';
  assert.match(liveHtml('offline', null, error), /Error 500/);
  assert.doesNotMatch(liveHtml('offline', null, error), /Not answering/);
  assert.match(liveHtml('offline', null, 'connect refused'), /Not answering/);
  assert.equal(liveLine('offline', 3 * 60000, '500').word, 'Error 500 · data from 3 min ago');
  const h = pausedHtml({ error });
  assert.match(h, /error 500/);
  assert.match(h, /It said: database is &lt;locked&gt;/);
  assert.doesNotMatch(h, /limit=500|tickets\?/);
  assert.doesNotMatch(pausedHtml({ error: 'x: HTTP 500' }), /It said/);
});

test('the outcome overview: the goal comes from the body, Needs you is counts, and Done when is a checklist of cards', async () => {
  const { goalText, needsSummary, relatedTo } = await import('../web/views/outcome.js');
  assert.equal(goalText('Summary: short\n\n## Goal\n\nThe owner has a site.\n\n## Done when\n- x'), 'The owner has a site.');
  assert.equal(goalText('Summary: A simple site\n\nmore'), 'A simple site');
  assert.equal(goalText('Done when\n- [x] Raw line\n\nKept true when\n- [ ] Other'), '', 'a Done when or Kept true when list is never the summary');
  assert.equal(goalText('Done when\n- [ ] x\n\nA fast site'), 'A fast site');
  const kids = [{ id: 'A', stage: 'waiting' }, { id: 'B', stage: 'new', blockers: ['A'] }, { id: 'C', stage: 'new', blockers: ['B'] }, { id: 'D', stage: 'done', blockers: ['A'] }];
  const s = needsSummary({ asks: [kids[0]], kids }, {}, 1000);
  assert.equal(s.n, 1); assert.equal(s.blocks, 2); assert.deepEqual(s.kinds, [['Review', 1]]);
  assert.deepEqual(relatedTo('The timeline appends entries with verbs', [{ id: 'X', title: 'Timeline appends entries' }, { id: 'Y', title: 'Runbook tab' }]).map(k => k.id), ['X']);
});

test('paused keeps the data: only an engine with no data at all fills the page, and the last answer survives a reload', async () => {
  const { fullPageError, snapPack, snapUnpack, liveLine } = await import('../web/model/status.js');
  assert.equal(fullPageError('offline', true), false, 'paused with data shows the data');
  assert.equal(fullPageError('offline', false), true, 'no data at all is the error page');
  assert.equal(fullPageError('live', false), false);
  const snap = snapUnpack(snapPack({ tickets: [{ id: 'A-1' }], lanes: [], next: [], runs: [], stats: null }, 1000));
  assert.deepEqual(snap.tickets, [{ id: 'A-1' }]);
  assert.equal(snap.at, 1000);
  assert.equal(snapUnpack('not json'), null);
  assert.equal(snapUnpack(JSON.stringify({ v: 1, tickets: 'x', at: 1 })), null);
  assert.equal(liveLine('offline', 3 * 60000).word, 'Not answering · data from 3 min ago');
});

test('Learning reads the engine lesson shape: tabs by status, scope chips, sources named by their run', async () => {
  const { learningHtml } = await import('../web/views/learning.js'), { lessonRow } = await import('../web/model/lessons.js');
  const now = Date.now();
  const rows = [
    { id: 'a', text: 'Read the test first', scope: 'board', status: 'proposed', sources: ['r1', 'r2'], at: now - 36e5 },
    { id: 'b', text: 'Say which numbers were measured', scope: 'all', status: 'kept', sources: [], at: now - 864e5 },
    { id: 'c', text: 'Old <rule>', scope: 'repo', status: 'retired', sources: ['r3'], at: now - 2 * 864e5 },
  ];
  const run = id => (id === 'r1' ? { ticket: 'OF-1', title: 'Fix the page', href: '#/outcomes/OF-0/tickets/OF-1', at: now - 6e4 } : null);
  const h = learningHtml(rows, { now, tab: 'proposed', run });
  assert.match(h, /To review <span class="f">1<\/span>/);
  assert.match(h, /In use <span class="f">1<\/span>/);
  assert.match(h, /Retired <span class="f">1<\/span>/);
  assert.match(h, /data-act="lesson:kept:a"/);
  assert.match(h, /data-act="lesson:retired:a"/);
  assert.match(h, /href="#\/outcomes\/OF-0\/tickets\/OF-1"/, 'a source run opens its ticket');
  assert.match(h, /Run r2/, 'a run the page does not know still shows its id');
  assert.match(learningHtml(rows, { now, tab: 'retired' }), /Old &lt;rule&gt;/);
  assert.match(learningHtml(rows, { now, tab: 'retired' }), /data-act="lesson:kept:c"/);
  assert.equal(lessonRow({ id: 'x', text: 't', state: 'active', source: 'OF-2' }).status, 'kept', 'the older shape still reads');
  assert.doesNotMatch(h, />Sample</, 'real rows carry no sample tag');
  assert.match(learningHtml(rows.map(r => ({ ...r, sample: true })), { now }), />Sample</, 'sample rows are labelled');
  assert.equal(lessonRow({ id: 'x', text: 't', state: 'dropped' }).status, 'retired');
});

test('a view whose route the engine lacks says the engine is too old, and names its version', () => {
  assert.match(tooOldHtml('lessons', { version: '0.3.0', api: '0.4.0' }), /Outcome Factory 0\.3\.0 cannot show lessons yet\. Update it/);
  assert.match(tooOldHtml('lessons', null), /This Outcome Factory cannot show lessons yet/); // an engine older than the version route
});

test('a question shows its pictures from body.attachments through /api/blobs, never inline', () => {
  const q = { kind: 'question', round: 1, body: { text: 'Which logo?', choices: [{ label: 'Round' }],
    attachments: [{ hash: 'abc123', name: 'logo.png', type: 'image/png' }, { hash: 'def456', name: 'notes.pdf', type: 'application/pdf' }] } };
  const html = needsHtml([{ t: { id: 'T-1', title: 'Logo' }, q, outcome: null }], { sel: 'T-1', detail: { 'T-1': { entries: [q] } }, api: 'http://engine.test' });
  assert.match(html, /<img src="http:\/\/engine.test\/api\/blobs\/abc123" alt="logo.png">/);
  assert.match(html, /<a class="lnk" href="http:\/\/engine.test\/api\/blobs\/def456"[^>]*>notes.pdf<\/a>/);
});

test('New outcome is a chat-led intake: one column, a question with numbered choices, then an editable proposal', () => {
  const ask = { id: 'm1', role: 'assistant', parts: [{ type: 'text', text: 'Got it.', state: 'done' }, { type: 'tool-askQuestion', toolCallId: 'q1', state: 'input-available', input: { question: 'Who <reads> them?', choices: ['Customers', 'Finance'] } }] };
  const msgs = [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Invoices in local currency' }] }, ask];
  const h = newHtml(blank, { msgs });
  assert.equal(count(h, /<h1[ >]/g), 1);
  assert.match(h, /Who &lt;reads&gt; them\?/);
  assert.match(h, /data-act="choose:q1:0"[^>]*>.*<kbd>1<\/kbd>.*Customers/s);
  assert.match(h, /data-act="choose:q1:1"/);
  assert.match(h, /form class="nw-say" data-act="chat"/, 'the person can always write their own answer');
  assert.doesNotMatch(h, /Repository|Priority|One-time/, 'repository, kind and priority wait for later');
  assert.doesNotMatch(h, /data-act="save:start"/, 'no Start before a proposal');
  // Answered: the question folds into a question and answer row.
  const answered = [msgs[0], { ...ask, parts: [ask.parts[0], { ...ask.parts[1], state: 'output-available', output: { answer: 'Customers' } }] }];
  assert.match(newHtml(blank, { msgs: answered }), /class="nw-qa"[^>]*>.*Who &lt;reads&gt; them\?.*Customers/s);
  const withReply = newHtml(blank, { msgs: [...answered, { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Customers' }] }] });
  assert.doesNotMatch(withReply, /class="nw-me">Customers/, 'an answer shows once, in its question row');
  // Proposal: the form is the proposal card, edited in place.
  const prop = { id: 'm2', role: 'assistant', parts: [{ type: 'tool-proposeOutcome', toolCallId: 'p1', state: 'input-available', input: { title: 'X', lines: ['a'], plan: [{ text: 's' }] } }] };
  const f = { ...blank, title: 'Invoices <local>', lines: ['Every invoice shows its currency'], plan: [{ text: 'Find the currency' }, { text: 'Show it', after: [1] }] };
  const p = newHtml(f, { msgs: [...answered, prop] });
  assert.match(p, /class="nw-prop"/);
  assert.match(p, /name="title" value="Invoices &lt;local&gt;"/);
  assert.match(p, /<textarea data-line="0" rows="2"[^>]*>Every invoice shows its currency<\/textarea>/, 'a line has room for its title and the sentence under it');
  assert.match(p, /data-plan="1" value="Show it"/);
  assert.match(p, /data-planline="1"[^>]*><option value="1" selected>Line 1<\/option><\/select>/, 'each ticket names its Done-when line');
  assert.match(p, /name="repo"/);
  assert.match(p, /data-act="save:start"/);
  assert.match(p, /data-act="say:Ask more questions before the plan"/);
});

test('New outcome without a planner is the plain form: title, done-when lines and plan', () => {
  const h = newHtml(blank, { planner: false });
  assert.match(h, /name="title"/);
  assert.match(h, /data-line="0"/);
  assert.match(h, /data-act="save:start"/);
  assert.doesNotMatch(h, /data-act="save:draft"/, 'no draft: the ticket door files a whole plan or nothing');
  assert.doesNotMatch(h, /data-act="chat"/);
});

test('a route the engine lacks shows by name in the bar, not as empty data', async () => {
  const { missingHtml } = await import('../web/views/status.js');
  assert.equal(missingHtml(new Set()), '');
  const h = missingHtml(new Set(['config', 'roles']));
  assert.match(h, /2 routes missing/);
  assert.match(h, /title="\/api\/config, \/api\/roles"/);
  assert.match(missingHtml(new Set(['lessons'])), /\/api\/lessons missing/);
});

test('a question draws its pictures whole, with their labels, under the question', async () => {
  // Seen live: a look review asked for a yes but the pictures were only in the desktop session.
  const { needsHtml } = await import('../web/views/question.js');
  const t = { id: 'X', stage: 'waiting', title: 'Pick a look' };
  const q = { kind: 'question', round: 1, at: 1, body: { text: 'Which?', choices: ['A', 'B'], images: [{ src: 'data:image/png;base64,AA', label: 'PRs, light' }, 'b.png'] } };
  const html = needsHtml([{ t, q, outcome: null, at: 1 }], { sel: 'X', detail: { X: { id: 'X', entries: [q] } } });
  assert.match(html, /2 pictures/);
  assert.match(html, /<img src="data:image\/png;base64,AA" alt="PRs, light"/);
  assert.match(html, /<figcaption>PRs, light<\/figcaption>/);
  const none = { ...q, body: { ...q.body, images: undefined } };
  assert.doesNotMatch(needsHtml([{ t, q: none, outcome: null, at: 1 }], { sel: 'X', detail: { X: { id: 'X', entries: [none] } } }), /pictures/);
});

// ---- An outcome that holds outcomes, in the Outcomes tab: what is below it counts, at any depth ----------------------------
test('a compound outcome rolls up the tickets under its child outcomes: marks, the running group, the questions and the child rows', async () => {
  const { outcomeSeg } = await import('../web/views/shared.js'), { railHtml } = await import('../web/views/rail.js'), { isMoving, asksOf } = await import('../web/model/tree.js'), { headHtml, overviewHtml } = await import('../web/views/outcome.js'), { outcomes } = await import('../web/model/outcomes.js');
  const T = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', updated: 1, ...extra });
  const ts = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), T('C', 'P', 'ready', { body: 'Done when\n- b\n' }), T('D', 'C', 'ready', { body: 'Done when\n- c\n' }),
    T('k1', 'D', 'running'), T('k2', 'D', 'waiting'), T('k3', 'D', 'done')];
  const outs = outcomes(ts, { now: 5, runs: [{ ticket: 'k1', state: 'running', started: 1, job: 'build' }] }), by = Object.fromEntries(outs.map(o => [o.id, o]));
  const byOut = by;
  try {
    assert.equal(outcomeSeg(by.P, { byOut }), 'drq', 'three tickets, not the one child outcome');
    assert.equal(isMoving(by.P, { byOut }), true);
    assert.deepEqual(asksOf(by.P, { byOut }).map(t => t.id), ['k2']);
    assert.match(railHtml(outs, 'P', { byOut }), /Running<\/div>[\s\S]*data-out="P"/);
    assert.match(railHtml(outs, 'P', { byOut }), /data-out="P"[\s\S]*?<span class="n">1\/3</);
    assert.match(headHtml(by.P, 'overview', 0, { now: 5, byOut }), /Needs you<span>1<\/span>/);
    const ov = overviewHtml(by.P, { detail: {}, metrics: null, runs: [], now: 5, seen: 0, byOut });
    assert.match(ov, /things? needs? you/); assert.match(ov, /Outcomes inside[\s\S]*href="#\/outcomes\/C"/); assert.match(ov, /Its child outcomes work toward this line/);
    assert.equal(outcomeSeg(by.D, { byOut }), outcomeSeg({ ...by.D }, { byOut }), 'a leaf outcome is unchanged');
  } finally { /* nothing is stored: the map came in as byOut */ }
});

test('nothing on the graph offers an Outcomes page', () => {
  const o = { id: 'o1', key: 'ABC-1', kind: 'outcome', title: 'Outcome one', asks: 0, live: [] };
  const h = graphHtml({ nodes: [o], links: [], columns: [] }, { filter: 'open', filters: { open: 'Open' }, sel: 'ABC-1' });
  assert.doesNotMatch(h, /Open in Outcomes/);
});

test('New outcome: an empty first message is refused by the field itself, not dropped without a word', () => {
  assert.match(newHtml(blank, {}), /<input class="inp" name="text"[^>]*required/);
});

// ---- Done-when line cards: the date on each line, and a line at wait shows its next look, last value and method ----------------
test('a done-when line card shows its date; a line at wait also shows its next look, last value and method', async () => {
  const { overviewHtml } = await import('../web/views/outcome.js'), { outcomes } = await import('../web/model/outcomes.js');
  const due = Date.UTC(2026, 11, 17, 12), next = Date.UTC(2026, 11, 11, 9);
  const head = { id: 'P', stage: 'ready', title: 'P', updated: 1, body: 'Done when\n- [ ] Fast for 7 days\n- [ ] Ships',
    lines: [{ state: 'wait', value: '1.6 s', method: 'Median of 20 cold loads', next, due }, { state: 'open', due: null }] };
  const [o] = outcomes([head, { id: 'k', parent: 'P', stage: 'ready', title: 'k', updated: 1 }], { now: 5 });
  const [wait, open] = overviewHtml(o, { now: 5 }).split('<details').slice(1);
  assert.match(wait, /class="dw-dt"[^>]*>Dec 17</); assert.match(wait, /Watched/);
  assert.match(wait, new RegExp(`<dt>Next look</dt><dd><span class="tm" data-since="${next}" data-mode="when">`), 'the next look is a live time, never clock text');
  assert.match(wait, /<dt>Last value<\/dt><dd>1\.6 s</); assert.match(wait, /<dt>Method<\/dt><dd>Median of 20 cold loads</);
  assert.match(open, /class="dw-dt"[^>]*><\/span>/, 'no date: an empty slot'); assert.doesNotMatch(open, /dw-f|Watched/);
});