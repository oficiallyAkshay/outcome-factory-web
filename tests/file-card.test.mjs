// The markdown card of a question that carries a versioned file: its changes, the button for the rest, the switch to the whole file and
// back, a first version, Change it first with no words, a question with its own choices, the close that tells the engine, and the plain
// question whenever the card is off or cannot draw.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { sizeGraph } from './helpers/boot.mjs';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';
import { S, onDraw, invalidate } from '../web/core/store.js';
import { draw } from '../web/draw.js';
import { dispatcher } from '../web/core/dispatch.js';
import { applyRoute } from '../web/ctl/nav.js';
import { load } from '../web/ctl/load.js';
import { stopChasing } from '../web/ctl/fresh.js';
import { fileCardOf } from '../web/model/filecard.js';
import '../web/ctl/answer.js';

const INDEX = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').split(/(?=<)/).filter(t => !/^<\/?(script|link)\b/i.test(t)).join('');
const dom = makeDom(INDEX);
dom.install();
dispatcher.install(dom.document);
sizeGraph(dom);
const realST = globalThis.setTimeout;
afterEach(() => { stopChasing?.(); return new Promise(r => realST(r, 30)); });

const H1 = 'a'.repeat(64), H2 = 'b'.repeat(64), TEXT = '# Plan\n\nWhole file text.\n';
const change = i => ({ status: 'changed', kind: 'paragraph', heading: `Plan > Part ${i}`, text: `new words ${i}`, old: `old words ${i}` });
const doc = (hash, version, since, date = '2027-01-03') => ({ hash, name: 'plan.md', type: 'text/markdown', title: 'The plan', version, date, change: '', ...(since ? { since } : {}) });
const SINCE = { from: 1, changes: Array.from({ length: 51 }, (_, i) => change(i + 1)), removed: [{ heading: 'Plan > Gone', kind: 'paragraph', old: 'removed words' }] };
const V1 = Qe(1, { text: 'Approve the plan?', attachments: [doc(H1, 1, null, '2027-01-03')] });
const v2 = (extra = {}, since = SINCE) => Qe(2, { text: 'Approve the plan?', card: { kind: 'file' }, attachments: [doc(H2, 2, since)], ...extra });

async function page(entries) {
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'running', { job: 'outcome' }), T('P-1', 'P', 'waiting')], extra: {
    'GET tickets/P-1': () => ({ id: 'P-1', entries: [...entries] }),
    'GET questions?state=open&limit=1000': () => { const q = entries.filter(e => e.kind === 'question').at(-1); return [{ ticket: 'P-1', round: q.round, at: q.at, ...q.body }]; },
    [`GET blobs/${H2}`]: TEXT,
    'POST tickets/P-1/answer': () => ({ ok: true }),
    'POST tickets/P-1/files/read': () => ({ ok: true }),
  } }));
  onDraw(draw);
  env.loc.hash = '#/needs/P-1'; applyRoute();
  const redraw = () => { invalidate(); env.flush(); env.frame(); };
  await load(); redraw();
  return { env, redraw };
}
const q = sel => [...dom.document.querySelectorAll(sel)];
const btn = text => q('.dec button').find(b => b.textContent.trim().startsWith(text));
const settle = () => new Promise(r => realST(r, 20));

test('the changes show first, the button opens the rest, the switch shows the whole file and back', async () => {
  const { env, redraw } = await page([V1, { kind: 'answer', round: 1, body: { choice: 'Yes' } }, v2()]);
  assert.match(q('.fcard .qdoc-t')[0].textContent, /v2/);
  assert.match(q('.fcard .qdoc-t')[0].textContent, /Changed since v1, which you read on Jan 3, 2027/);
  assert.equal(q('.fcard .fc-ch').length, 5, 'the first changes');
  assert.match(q('.fcard .fc-ch')[0].textContent, /Old text: old words 1/);
  assert.match(q('.fcard .fc-ch')[0].textContent, /New text: new words 1/);
  assert.equal(q('.fcard .fc-ch del').length, 5);
  btn("47 more changes").click(); redraw();
  assert.equal(q('.fcard .fc-ch').length, 52, 'all the changes are there, with the removed one');
  assert.match(q('.fcard .fc-ch')[51].textContent, /Removed/);
  assert.equal(btn('47 more'), undefined);
  btn('Show the whole file').click(); await settle(); redraw();
  assert.match(q('.fcard .md')[0].textContent, /Whole file text/);
  assert.equal(q('.fcard .fc-ch').length, 0);
  assert.ok(btn('Show the changes'));
  assert.ok(q('.fcard a[download]').length === 1, 'Download stays');
  btn('Show the changes').click(); redraw();
  assert.equal(q('.fcard .fc-ch').length, 52, 'the changes come back as they were');
  assert.deepEqual(env.sent('POST', /files\/read/), [], 'drawing and switching mark nothing as read');
});

test('a first version opens whole; the buttons name the version', async () => {
  await page([v2({}, { whole: 'first' })]);
  assert.match(q('.fcard .qdoc-t')[0].textContent, /First version/);
  assert.equal(btn('Show the whole file'), undefined, 'it is already whole');
  assert.ok(btn('Add note') && btn('Change it first') && btn('Approve v2'));
});

test('Change it first with no words is not sent; with words it is, as a file card answered by the owner', async () => {
  const { env, redraw } = await page([v2()]);
  btn('Change it first').click(); redraw();
  assert.ok(q('#p-ans').length, 'it asks what should change');
  btn('Send what should change').click(); await settle(); redraw();
  assert.deepEqual(env.sent('POST', /answer/), [], 'nothing sent');
  assert.match(q('.dec .msg-err')[0].textContent, /Write what should change/);
  q('#p-ans')[0].value = 'Shorten part 2'; q('#p-ans')[0].dispatchEvent(new Event('input', { bubbles: true }));
  btn('Send what should change').click(); await settle();
  const [sent] = env.sent('POST', /answer/);
  assert.equal(sent.body.text, 'Shorten part 2');
  assert.equal(sent.body.card, 'file'); assert.equal(sent.body.by, 'owner');
});

test('Approve sends the yes with the card, and the version is named', async () => {
  const { env } = await page([v2()]);
  btn('Approve v2').click(); await settle();
  const [sent] = env.sent('POST', /answer/);
  assert.equal(sent.body.choice, 'Yes'); assert.equal(sent.body.card, 'file');
});

test('a question with choices of its own keeps them, in place of Change it first and Approve', async () => {
  await page([v2({ choices: [{ label: 'Build it now' }, { label: 'Build it next week' }] })]);
  assert.deepEqual(q('.dec [role="radio"]').map(b => b.querySelector('b').textContent), ['Build it now', 'Build it next week', 'Something else']);
  assert.equal(btn('Change it first'), undefined); assert.equal(btn('Approve v2'), undefined);
  assert.ok(btn('Add note'), 'Add note stays');
});

test('the card is off or cannot draw: the question shows in its plain form and can be answered', async () => {
  const off = v2(); delete off.body.card;
  await page([off]);
  assert.equal(q('.fcard').length, 0); assert.equal(q('.dec [role="radio"]').length, 3);
  assert.equal(fileCardOf(v2({ attachments: [doc(H2, 2, { whole: 'weird' })] })), null, 'a since it cannot read draws no card');
  assert.equal(fileCardOf(v2({ attachments: [doc(H2, 2, null)] })), null, 'no since: no card');
});

test('closing a card whose file was opened tells the engine; one never opened tells nothing; the changes are there on opening again', async () => {
  let { env, redraw } = await page([v2()]);
  btn('Close').click(); await settle();
  assert.deepEqual(env.sent('POST', /files\/read/), [], 'never opened: nothing read');
  ({ env, redraw } = await page([v2()]));
  btn('Show the whole file').click(); await settle(); redraw();
  btn('Close').click(); await settle();
  const [r] = env.sent('POST', /files\/read/);
  assert.deepEqual(r.body, { round: 2, name: 'plan.md' });
  env.loc.hash = '#/needs/P-1'; applyRoute(); await load(); redraw();
  assert.equal(q('.fcard .fc-ch').length, 5, 'the changes are still there after it is opened again');
});
