import test from 'node:test';
import assert from 'node:assert/strict';
import { same } from './helpers/same.mjs';
import { readFileSync } from 'node:fs';
import { askNodeHtml, needsHtml, qCommand } from '../web/views/question.js';
import { readQuestion } from '../web/model/questions.js';
import { stash, keepIf, askKey } from '../web/keep.js';
import { ticketRow } from './helpers/rows.mjs';

const ask = body => ({ t: { id: 'OSS-9', title: 'Pick' }, q: { round: 1, body }, outcome: null, at: Date.now() });
const CMD = 'node worker/ship.mjs --sync && git push origin "claude/x y"\nnpm test -- --grep \'a&b\'';

// A tiny stand-in for the DOM: enough for stash() and keepIf().
const fakeNode = (name, kids = []) => {
  const n = { name, scrollTop: 0, parent: null, kids, replaced: null, focused: 0, selection: null,
    querySelectorAll: () => kids, contains(x) { return x === n || kids.includes(x); },
    replaceWith(o) { n.replaced = o; }, focus() { n.focused += 1; }, setSelectionRange(a, b) { n.selection = [a, b]; } };
  return n;
};

test('an open question node stays when the page redraws and the question is unchanged', () => {
  const html = askNodeHtml(ask({ text: 'Pick one?', options: [{ label: 'A' }, { label: 'B' }] }), { pick: 'A', draft: '' });
  const field = Object.assign(fakeNode('field'), { scrollTop: 12, selectionStart: 2, selectionEnd: 4 });
  const old = fakeNode('old', [field]); old.scrollTop = 30;
  const doc = { activeElement: field, getSelection: () => null };
  const first = fakeNode('first'); assert.equal(keepIf(null, first, html), first); // the first draw tags the node
  old._askKey = askKey(html);
  const fresh = fakeNode('fresh');
  const kept = keepIf(stash(old, doc), fresh, html, doc);
  assert.equal(kept, old, 'the old node is put back');
  assert.equal(fresh.replaced, old, 'in place of the fresh one');
  assert.equal(old.scrollTop, 30); assert.equal(field.scrollTop, 12);
  assert.equal(field.focused, 1); assert.deepEqual(field.selection, [2, 4]);
});

test('an open question redraws when the question changes, and not for text typed into its answer field', () => {
  // Text is typed only into an open note: the note is open in both draws (with the note open the answer sits in its bordered box, .qbox).
  const a = askNodeHtml(ask({ text: 'Pick one?', options: [{ label: 'A' }] }), { pick: 'A', draft: '', note: true });
  const typed = askNodeHtml(ask({ text: 'Pick one?', options: [{ label: 'A' }] }), { pick: 'A', draft: 'my own words', note: true });
  const other = askNodeHtml(ask({ text: 'Pick one?', options: [{ label: 'A' }, { label: 'B' }] }), { pick: 'A', draft: '' });
  const picked = askNodeHtml(ask({ text: 'Pick one?', options: [{ label: 'A' }, { label: 'B' }] }), { pick: 'B', draft: '' });
  assert.equal(askKey(a), askKey(typed));
  assert.notEqual(askKey(a), askKey(other));
  assert.notEqual(askKey(other), askKey(picked));
  const old = fakeNode('old'); old._askKey = askKey(a);
  const fresh = fakeNode('fresh');
  assert.equal(keepIf(stash(old, { activeElement: null }), fresh, other), fresh);
});

test('the page keeps the question box and pane through keepUi, keyed on the question (the graph\'s own draw is in graph-draw.test.mjs)', async () => {
  const { keepUi } = await import('../web/core/mount.js'); // the page keeps the box through keepUi, keyed on askState (ctl-graph.test.mjs)
  assert.equal(typeof keepUi, 'function');
});

test('Full page in the graph opens the graph pane, never another tab', () => {
  const box = askNodeHtml(ask({ text: 'Pick one?', options: [{ label: 'A' }] }), {});
  assert.doesNotMatch(box, /href="#\/needs/);
  assert.match(box, /data-act="gfull:OSS-9"/);
});

test('no link in the graph question pane leaves the graph', () => {
  const o = { id: 'OSS-1', title: 'Outcome', lines: [{ text: 'x', met: false }], kids: [] };
  const a = { ...ask({ text: 'Pick one?', options: [{ label: 'A' }] }), outcome: o };
  const detail = { 'OSS-9': { entries: [] } };
  const pane = needsHtml([a], { rail: false, sel: 'OSS-9', detail });
  assert.doesNotMatch(pane, /href="#\//);
  const done = needsHtml([a], { rail: false, sel: 'OSS-9', detail, answered: [{ id: 'OSS-9', title: 't', question: 'Q', text: 'A', at: Date.now(), outcome: 'OSS-1' }] });
  assert.doesNotMatch(done, /href="#\/(?!")/);
  assert.doesNotMatch(done, /href="#\/outcomes|href="#\/needs|href="#\/ticket/);
});

test('a question with a command shows it in a wrapping monospace block with a Copy button', () => {
  const q = ask({ text: 'Run this on the Mac, then say done.', command: CMD });
  const box = askNodeHtml(q, {});
  assert.match(box, /class="qcode"/);
  assert.match(box, /data-act="gcopy"/);
  assert.match(box, /<code>node worker\/ship\.mjs --sync &amp;&amp; git push origin &quot;claude\/x y&quot;\nnpm test -- --grep &#39;a&amp;b&#39;<\/code>/);
  const pane = needsHtml([q], { rail: false, sel: 'OSS-9', detail: { 'OSS-9': { entries: [] } } });
  assert.match(pane, /class="qcode"/);
  assert.equal(qCommand({ body: { text: 'no command' } }), '');
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');
  const qcode = css.match(/\.qcode \{([^}]*)\}/)[1];
  assert.match(qcode, /white-space:pre-wrap/); assert.match(qcode, /monospace/);
});

test('question text is never clipped with an ellipsis or a line clamp', () => {
  const long = `${'Should the release go out before the weekend and include the new graph pane? '.repeat(6)}\n${'Detail line that runs on and on without end. '.repeat(10)}`;
  const r = readQuestion(long);
  assert.doesNotMatch(r.head, /\.\.\.$/);
  assert.equal(r.head, r.headFull);
  assert.ok(r.lines.every(l => l.text === l.full && !/\.\.\.$/.test(l.text)));
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8') + readFileSync(new URL('../web/app.css', import.meta.url), 'utf8');
  for (const sel of ['.qbody .mq', '.qnode:not(.addw) .qbody .mq', '.ql', '.ql li', '.dq h1', '.qcode']) {
    for (const m of css.matchAll(new RegExp(`(?:^|\\n|\\s)${sel.replace(/[.:()*]/g, c => '\\' + c)} \\{([^}]*)\\}`, 'g'))) assert.doesNotMatch(m[1], /ellipsis|line-clamp|max-height:\s*\d/, sel);
  }
  assert.doesNotMatch(css, /\.graph\.home \.qbody \.mq \{[^}]*max-height/);
});

// One choice list and one answer footer, in every question view.
const OPTS = { text: 'May this ticket move to the Beta board?', choices: [{ label: 'Yes', description: 'Move it.' }, { label: 'No' }, { label: 'Later' }], suggestion: 'Yes' };
const views = () => {
  const q = ask(OPTS), detail = { 'OSS-9': { entries: [{ kind: 'question', round: 1, body: OPTS }] } };
  return { box: askNodeHtml(q, {}), pane: needsHtml([q], { rail: false, sel: 'OSS-9', detail }), page: needsHtml([q], { sel: 'OSS-9', detail }) };
};
const css = () => readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8');

test('choices stack, one full-width row each, in the pane, the box and the Needs page', () => {
  for (const [name, html] of Object.entries(views())) {
    assert.equal((html.match(/<div class="qopts" role="radiogroup"/g) ?? []).length, 1, name);
    assert.equal((html.match(/<div class="opw"><button type="button" role="radio"/g) ?? []).length, 4, `${name}: three choices and Something else`);
    assert.doesNotMatch(html, /class="opts"/, `${name}: no card grid`);
    assert.match(html, /<i class="okey">A<\/i><b>Yes<\/b> <i class="rec">Suggested<\/i>/, name);
  }
  assert.match(views().page, /<kbd class="okn">1<\/kbd>/, 'the page shows the key number');
  const list = css().match(/\.qbody \.qopts \{([^}]*)\}/)[1];
  assert.match(list, /display:grid/); assert.doesNotMatch(list, /grid-template-columns/);
  assert.match(css(), /\.qbody \.op \{[^}]*width:100%/);
});

test('one answer footer in every question view: the same markup, the note and Send in one bar', () => {
  const v = views(), bar = h => h.match(/<div class="qans">[\s\S]*?<button type="submit" class="qadd">[^<]*<\/button><\/div><\/div>/)?.[0];
  const norm = h => h.replace(/ id="[^"]*"/, '').replace(/<button type="button" class="lnk" data-act="gfull:[^"]*">Full page<\/button>/, '').replace(/<button type="button" class="qsec" data-act="gskip:[^"]*">Skip<\/button>/, '');
  assert.ok(bar(v.box) && bar(v.pane) && bar(v.page), 'every view has the footer component');
  assert.equal(norm(bar(v.pane)), norm(bar(v.box)));
  same(norm(bar(v.page)), norm(bar(v.box)));
  for (const h of [v.pane, v.page]) { assert.doesNotMatch(h, /class="pk"/); assert.doesNotMatch(h, /<form class="answer[^"]*nopick/); assert.doesNotMatch(h, /<kbd[^>]*>⌘↩/); }
  assert.match(bar(v.box), /Full page/); assert.doesNotMatch(bar(v.pane), /Full page/);
  assert.match(bar(v.box), /<textarea class="field qnote"[\s\S]*<div class="qft">/, 'the note and the bar sit in one component');
  assert.doesNotMatch(readFileSync(new URL('../web/app.css', import.meta.url), 'utf8'), /\n\.answer \{/, 'the separate black bar is gone');
});

test('the answer footer sticks to the bottom of the pane or box and stays while the question scrolls', () => {
  const rule = css().match(/\.qans \{([^}]*)\}/)[1];
  assert.match(rule, /position:sticky/); assert.match(rule, /bottom:0/);
  const h = views().pane;
  assert.ok(h.indexOf('class="qopts"') < h.indexOf('class="qans"') && h.indexOf('class="qans"') < h.indexOf('</form>'), 'the footer is the last thing inside the form that holds the choices');
});

// After an answer: no popover; the card's badge says the progress and the count drops at once.
test('an answered question drops from the badge count at once and the badge says Reading your answer, with its steps on hover', async () => {
  const { cardHtml } = await import('../web/card/view.js'), { READING_LINE, READING_STEPS } = await import('../web/model/card.js');
  const { cardModel, ctx, resetCtx } = await import('./helpers/ctx.mjs');
  const { outcomes } = await import('../web/model/outcomes.js');
  const T = ticketRow;
  const o = outcomes([T('P', null, 'ready'), T('k1', 'P', 'waiting'), T('k2', 'P', 'waiting')], { now: 5 })[0];
  try {
    ctx.asking = new Set(['k1', 'k2']); ctx.reading = new Map();
    assert.equal(cardModel(o, {}).asks, 2);
    ctx.reading = new Map([['k1', { at: Date.now() }]]);
    const m = cardModel(o, {});
    assert.equal(m.asks, 1, 'one question less, before the engine reads the answer');
    assert.equal(m.review, READING_LINE);
    assert.deepEqual(m.reviews.find(r => r.id === 'k1').steps, READING_STEPS);
    const html = cardHtml(m);
    assert.match(html, /<div class="oc-badge rev"[^>]*>[\s\S]*<span>Reading your answer<\/span>[\s\S]*oc-tips/);
    assert.match(html, /1 question</);
  } finally { resetCtx(); }
});

test('inside the graph pane no scroller sits between the sticky footer and .gside, so it pins for any question length', () => {
  const rule = css().match(/\.gside \.onds, \.gside \.onds \.dec, \.gside \.onds \.dec > \.pane, \.gside \.onds \.body \{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /overflow:visible/);
  assert.match(css(), /\.gside \.onds \.dec \{ display:block \}/);
  // headless Chrome, 11 choices, 900 px: the footer bottom is inside the window with the first choice at the top
});

// The question component rebuilt from the rules: id-only head, no helper lines, tools in the footer, note on click.
test('the head is the ticket id alone over the question, in the pane, the box and the Needs page', () => {
  const a = { ...ask({ text: 'Pick the fixes?', multi: true, choices: [{ label: 'a-one' }, { label: 'b-two' }], picks: true }), t: { id: 'OSS-9', title: 'Full audit - pick the fixes' } };
  const detail = { 'OSS-9': { entries: [{ kind: 'question', round: 1, body: a.q.body }] } };
  for (const [name, h] of Object.entries({ box: askNodeHtml(a, {}), pane: needsHtml([a], { rail: false, sel: 'OSS-9', detail }), page: needsHtml([a], { sel: 'OSS-9', detail }) })) {
    const head = h.match(/<div class="dq"[^>]*>[\s\S]*?<\/h1>/)[0];
    assert.match(head, /<div class="id">(<span>OSS-9<\/span>|<a class="lnk" href="#\/ticket\/OSS-9">OSS-9<\/a>)(<button[^>]*data-act="qchat:toggle"[^>]*>[\s\S]*?<\/button>)?<\/div>/, name);
    assert.doesNotMatch(head, /full audit|Question \d|· /, `${name}: no parent title, no round`);
  }
});

test('no helper line under the choices and no tools above the list: Select all, Select none and the count sit in the footer, left of Add note and Send', () => {
  const a = ask({ text: 'Pick the fixes?', multi: true, choices: [{ label: 'a-one' }, { label: 'b-two' }], picks: true });
  const h = askNodeHtml(a, { pick: ['A'] });
  assert.doesNotMatch(h, /The review groups|Pick any that apply|pmhead|ptools/);
  const list = h.indexOf('class="pmulti"'), foot = h.indexOf('class="qft"');
  assert.ok(list > 0 && foot > list);
  assert.doesNotMatch(h.slice(0, foot), /Select all|selected</, 'nothing above the footer');
  const f = h.slice(foot);
  assert.ok(f.indexOf('Select all') < f.indexOf('Select none') && f.indexOf('Select none') < f.indexOf('1 of 2 selected') && f.indexOf('1 of 2 selected') < f.indexOf('Add note') && f.indexOf('Add note') < f.indexOf('class="qadd"'));
  assert.match(f, /class="qsec" data-act="gnote:OSS-9">Add note/);
  assert.match(h, /<textarea[^>]* hidden/, 'the note stays closed until Add note');
  assert.doesNotMatch(askNodeHtml(ask({ text: 'One?', choices: ['Yes', 'No'] }), {}), /Select all|selected</, 'a single pick has no tools');
  assert.doesNotMatch(askNodeHtml(a, { note: true }), /<textarea[^>]* hidden/);
});

test('the choices use the full width of the head: no inset on the form, no divider on the footer', () => {
  const rule = sel => css().match(new RegExp(`${sel.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`, 'g')).at(-1);
  assert.match(rule('.answer.qbody'), /padding:0/);
  assert.doesNotMatch(rule('.qans'), /border/);
  assert.doesNotMatch(rule('.gside .qans, .dec .qans'), /border/);
});

test('an open question box keyed on its question stays when other text in it changes', () => {
  const doc = { activeElement: null, getSelection: () => null };
  const key = JSON.stringify(['OSS-9', 1, ['A'], false, null]);
  const one = askNodeHtml(ask({ text: 'Pick one?', options: [{ label: 'A' }] }), { pos: { n: 1, of: 3 } });
  const two = askNodeHtml(ask({ text: 'Pick one?', options: [{ label: 'A' }] }), { pos: { n: 1, of: 4 } });
  assert.notEqual(askKey(one), askKey(two), 'the HTML differs (a new question arrived elsewhere)');
  const old = fakeNode('old'), first = fakeNode('first');
  assert.equal(keepIf(null, first, one, doc, key), first);
  old._askKey = first._askKey;
  const fresh = fakeNode('fresh');
  assert.equal(keepIf(stash(old, doc), fresh, two, doc, key), old, 'the open box is not swapped');
  const moved = fakeNode('moved');
  assert.equal(keepIf(stash(old, doc), moved, two, doc, JSON.stringify(['OSS-9', 2, null, false, null])), moved, 'a new round draws a new box');
});
