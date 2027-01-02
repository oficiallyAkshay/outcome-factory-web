process.env.TZ = 'America/New_York'; // the reader's own zone in these tests
// The step panel: hovering or focusing a Done-when line opens one card beside the outcome card: the head, the tabs Work, Proof and
// Timeline, the chosen tab, and the edits last. A step with a typed proof opens on Proof, locked or not; Proof says the answer,
// when it was checked, the chart, the goal and the quiet notes. Every case reads the engine's live shape
// (tests/fixtures/typed-proof-live.json: typedView of GET /api/tickets/:id).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml } from '../web/card/view.js';
import { stepPanelHtml } from '../web/card/step-panel.js';
import { chartHtml } from '../web/card/proof-chart.js';
import { cardModel } from './helpers/ctx.mjs';
import { ticker } from '../web/card/tick.js';
import { tabs, selected, answer, chart, values, notes, count, mark, text } from './helpers/panel.mjs';
import { ticketRow as T } from './helpers/rows.mjs';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8'));
const d = n => Date.UTC(2026, 11, n, 14, 0), NOW = d(19) + 3_600_000; // 9:00 AM Eastern on Dec n
const TEXT = 'Checkout opens in under 2 seconds';
// A line record as GET /api/tickets/:id sends it: the engine's line, its lock, its next check and its typedProof.
const rec = (tp, extra = {}) => ({ text: TEXT, state: tp.state === 'met' ? 'met' : 'open', proof: tp.proof, locked: tp.lock.locked, waitsFor: tp.lock.waitsFor, nextCheck: tp.state === 'waiting' || tp.state === 'not met' ? d(20) : null, typedProof: tp, ...extra });

// One outcome: line 1 needs no proof and holds a done ticket; line 2 is the case, after line 1, with its own tickets.
function card(line2, tickets = [['done', 'AST-2', 'Load images when seen']]) {
  const recs = [{ text: 'Keys cycle on spend', state: 'open' }, { ...line2, parents: [1] }].map((r, i) => ({ line: i + 1, ...r }));
  const body = `Done when\n${recs.map(r => `- ${r.text}`).join('\n')}\n`;
  const ts = [T('P', null, 'ready', { body, lines: recs }), T('AST-1', 'P', 'done', { line: 1, title: 'Load images when seen' }), ...tickets.map(([stage, id, title]) => T(id, 'P', stage, { line: 2, title }))];
  const by = Object.fromEntries(outcomes(ts).map(o => [o.id, o])), m = cardModel(by.P, by);
  return { m, line: n => { const l = m.lines.find(x => x.text === recs[n - 1].text); return { l, h: stepPanelHtml(l) }; } };
}
const on = (l, tab, more = {}) => stepPanelHtml(l, { tab, ...more });
const links = h => [...h.matchAll(/<a class="lc-tk" href="#\/ticket\/([^"]+)"[^>]*>/g)].map(x => x[1]);

after(() => ticker.stop()); // a card with a time on it keeps the page's one tick running

test('the model takes the four states and the check-ins from the typed proof, and the old states are gone', () => {
  for (const [k, want] of [['locked', 'locked'], ['waiting', 'waiting'], ['met', 'met'], ['notMet', 'not met']]) {
    const { l } = card(rec(LIVE[k]), [['ready', 'AST-2', 'Load images when seen']]).line(2);
    assert.equal(l.proof, want, k);
    assert.deepEqual(l.card.checkIns, LIVE[k].checkIns, `${k}: the check-ins as the engine sends them`);
  }
  const { l } = card(rec(LIVE.locked)).line(2);
  assert.equal(l.card.waitsFor, 2, 'the lock waits for the count the engine gives');
  // The engine's waiting proof with open tickets stays waiting with its count: no lock is made from the tickets.
  const list = card({ text: TEXT, state: 'open', proof: LIVE.waiting.proof }, [['ready', 'AST-2', 'a'], ['running', 'AST-3', 'b'], ['done', 'AST-4', 'c']]).line(2).l;
  assert.equal(list.proof, 'waiting');
  const wt = card(rec({ ...LIVE.waiting, lock: { locked: false, waitsFor: 2 } }), [['ready', 'AST-2', 'a'], ['running', 'AST-3', 'b']]).line(2);
  assert.equal(wt.l.proof, 'waiting');
  assert.ok(notes(wt.h).includes('Must hold for 7 days'), 'what it still has to keep shows');
  const mt = card(rec({ ...LIVE.met, lock: { locked: false, waitsFor: 2 } }), [['ready', 'AST-2', 'a'], ['running', 'AST-3', 'b']]).line(2);
  assert.ok(notes(mt.h).includes('Waits for 2 tickets'), 'a met proof with 2 open tickets says it waits for 2 tickets');
  assert.equal(card({ text: TEXT, state: 'open', proof: LIVE.waiting.proof }).line(2).l.proof, 'waiting', 'its tickets done: waiting');
  assert.equal(card({ text: TEXT, state: 'open', proof: LIVE.waiting.proof, typedProof: { ...LIVE.waiting, state: 'late' } }).line(2).l.proof, 'waiting', 'a state the engine no longer sends reads as waiting');
  const src = ['web/model/card.js', 'web/model/outcomes.js', 'web/ui/marks.js', 'web/card/view.js', 'web/card/step-panel.js'].map(f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
  assert.doesNotMatch(src, /'needs proof'|'checking'|'late'|'failed or late'|fp-chk|pstate|\.samples\b/, 'no old proof state is left in the card or its model');
});

test('locked: the panel opens on Proof, which says what it waits for and what it proves after that; Work has the tickets as links', () => {
  const { l } = card(rec(LIVE.locked), [['done', 'AST-2', 'Load images when seen'], ['running', 'AST-3', 'Cache the cart call'], ['ready', 'AST-4', 'Drop the old script']]).line(2);
  const p = stepPanelHtml(l), h = on(l, 'work');
  assert.deepEqual(mark(p), ['fp-lock', 'Proof locked']);
  assert.deepEqual(tabs(h).map(t => t.slice(0, 3)), [['work', true, '1 of 3 done'], ['proof', false, 'Not checked'], ['timeline', false, 'No check yet']]);
  assert.deepEqual(links(h), ['AST-2', 'AST-3', 'AST-4'], 'each ticket is a link to it');
  assert.doesNotMatch(h, /lx-proof/, 'what it proves is on the Proof tab only');
  assert.equal(answer(p), '– • Limit 2 s');
  assert.match(text(p), /Goal: under 2 s|under 2 seconds/);
  assert.ok(notes(p).includes('Must hold for 7 days'));
  assert.equal(selected(p), 'proof');
  assert.doesNotMatch(p + h, /Next in|pcheck:run/, 'no next check and no Check now while locked');
  assert.doesNotMatch(p, /lc-tks/, 'the tickets show once, on Work');
});

test('Work shows the tickets at every stage; the panel opens on Proof; there is no Met tab', () => {
  for (const k of ['waiting', 'met', 'notMet']) {
    const { l } = card(rec(LIVE[k]), [['done', 'AST-2', 'Load images when seen'], ['ready', 'AST-3', 'Cache the cart call']]).line(2);
    const h = stepPanelHtml(l), w = on(l, 'work');
    assert.match(h, /aria-labelledby="lc-tab-proof"/, `${k} opens on Proof`);
    assert.doesNotMatch(h, /lc-tks/);
    assert.equal(links(w).length, 2, `${k}: Work lists its tickets, each a link`);
    assert.doesNotMatch(w, /lx-big|data-pc|Next in/, `${k}: Work holds no proof`);
    assert.deepEqual(tabs(h).map(t => t[0]), ['work', 'proof', 'timeline']);
    assert.match(w, /<button type="button" role="tab" class="lc-sg[^"]*" id="lc-tab-work"[^>]*aria-selected="true"/);
  }
  const { l } = card(rec(LIVE.waiting), []).line(2);
  assert.match(on(l, 'work'), /No tickets yet/);
});

test('waiting: the answer, how often once, the chart, the goal, and a skipped and an unread check with their reasons', () => {
  const { h } = card(rec(LIVE.waiting)).line(2);
  assert.deepEqual(mark(h), ['fp-wait', 'Waiting for proof']);
  assert.equal(tabs(h)[0][2], '1 of 1 done');
  assert.match(answer(h), /^1\.9 s • Limit 2 s$/);
  assert.equal(chart(h).form, 'limit');
  assert.deepEqual(chart(h).goal, { comparison: '<', number: 2, unit: 'seconds' }, 'the limit is drawn');
  assert.deepEqual(values(h), [1.7, 1.8, 1.6, 1.9], 'oldest on the left; a skipped or unread one has no value');
  assert.deepEqual(chart(h).points.filter(p => p.v == null).map(p => [p.kind, p.reason]), [['skipped', 'the stream was paused'], ['unread', 'the status page answered 503']], 'each reason is in the chart');
  assert.doesNotMatch(text(h), /status\.example\.com|Why 7 days|covers one full week/, 'where it is read stays out');
  assert.equal(count(h, /Daily at 9:00 AM/), 1, 'how often stands once, in Eastern');
  assert.equal(count(h, /data-mode="soon"/), 1, 'the next check stands once');
  assert.equal(count(text(h), /7 days/), 1, 'the window shows once');
});

test('met: the day it was met, the readings are all in, and no next check and no Check now', () => {
  const { h } = card(rec(LIVE.met)).line(2);
  assert.deepEqual(mark(h), ['fp-ok', 'Met with proof']);
  assert.ok(notes(h).some(n => /^Met Dec \d+, 9:00 AM$/.test(n)), notes(h).join('|'));
  assert.equal(values(h).length, 4);
  assert.doesNotMatch(h, /Next in|data-mode="soon"|pcheck:run/);
});

test('a proof the engine calls not met reads as waiting with a note, and the miss keeps its value and is marked failed', () => {
  const { h } = card(rec(LIVE.notMet)).line(2);
  assert.equal(notes(h)[0], 'The due date passed and the target is not met');
  assert.ok(chart(h).points.some(p => p.v === 2.4 && p.kind === 'miss' && !p.ok), 'the miss keeps its point');
});

test('a yes target, an event trigger, a machine and no check-in yet read in words', () => {
  const proof = { target: 'yes', window: null, trigger: { type: 'event', event: 'pr-merged' }, source: { type: 'command', command: 'npm run probe', read: 'ok' }, readOn: 'mini' };
  const { h } = card(rec({ ...LIVE.waiting, proof, checkIns: [], next: { kind: 'event', event: 'pr-merged' } })).line(2);
  assert.equal(answer(h), '–');
  assert.match(h, /When a pull request merges/);
  assert.deepEqual(chart(h).points, [], 'no reading: the frame and its goal only');
  assert.doesNotMatch(h, /npm run probe/, 'the source stays out');
  const yes = card(rec({ ...LIVE.met, proof, checkIns: [{ kind: 'value', value: true, made: d(18), counts: true }, { kind: 'value', value: false, made: d(17), counts: true }] })).line(2).h;
  assert.deepEqual([chart(yes).form, chart(yes).points.map(p => p.ok)], ['yesno', [true, false]]);
});

test('long text shows once and whole: nothing is cut or folded away', () => {
  const what = 'The read job stores a reading at every age and each view shows it as sketched, with a floor note where a figure is withheld.';
  const l = card(rec(LIVE.waiting)).line(2).l;
  l.card.what = what;
  const h = stepPanelHtml(l);
  assert.equal(h.split(what).length, 2, 'the sentence is there once');
  assert.ok(h.includes(`<span class="lc-say">${what}</span>`), 'as it stands, with no fold over it');
  l.card.spec = { ...l.card.spec, measure: 'for views to show the readings' };
  assert.match(stepPanelHtml(l), /<span class="lx-full">Goal: under 2 s for views to show the readings\.<\/span>/);
});

test('a count to reach reads 2 of 3, and a very long streak draws a bounded row and counts the rest', () => {
  const proof = { ...LIVE.waiting.proof, target: { comparison: '>=', number: 3, unit: 'count' }, window: { count: 30, unit: 'days', reason: 'a month' } };
  const { h } = card(rec({ ...LIVE.waiting, proof, checkIns: [{ kind: 'value', value: 2, made: d(19), counts: true }] })).line(2);
  assert.equal(answer(h), '2 of 3');
  assert.equal(count(text(h), /of 3\b/), 1, 'the denominator once, in the answer, never in each mark');
  assert.match(text(h), /Goal: at least 3\./);
  const long = chartHtml({ ...chart(h), form: 'streak', goal: { comparison: '>=', number: 80, unit: 'count' }, items: [{ name: 'a', ok: true }] });
  assert.equal(count(long, /class="none"/), 34);
  assert.match(long, /45 more to go/);
});

test('bytes read in MB, a unit the measure repeats is left out, and a zero goal reads as the good state', () => {
  const draw = (target, measure, value) => card(rec({ ...LIVE.waiting, proof: { ...LIVE.waiting.proof, target, measure }, checkIns: [{ kind: 'value', value, made: d(19), counts: true }] })).line(2).h;
  const goal = h => text(h.match(/<span class="(?:lc-say|lx-full)">(Goal.*?)<\/span>/)[1]);
  const mem = draw({ comparison: '<=', number: 157286400, unit: 'bytes' }, 'of memory held', 125829120);
  assert.equal(goal(mem), 'Goal: at most 150 MB of memory held.');
  assert.match(answer(mem), /^120 MB • Limit 150 MB$/);
  assert.equal(goal(draw({ comparison: '<=', number: 5, unit: 'minutes' }, 'minutes for the longest spell to end', 1.9171)), 'Goal: at most 5 min for the longest spell to end.');
  assert.equal(goal(draw({ comparison: '>=', number: 54, unit: 'count' }, 'of 60 supplier rows are right', 23)), 'Goal: at least 54 of 60 supplier rows are right.');
  assert.equal(goal(draw({ comparison: '>=', number: 90, unit: 'percent' }, 'of duties are right', 44)), 'Goal: at least 90% of duties are right.');
  assert.equal(goal(draw({ comparison: '>=', number: 100, unit: 'percent' }, 'of cards carry a label', 40)), 'Goal: 100% of cards carry a label.');
  const zero = { comparison: '=', number: 0, unit: 'count' };
  const no = draw(zero, 'items wrongly removed', 0);
  assert.equal(goal(no), 'Goal: no items wrongly removed.');
  assert.equal(answer(no), '0 items wrongly removed');
  const all = draw(zero, 'of planted items survive', 2);
  assert.equal(goal(all), 'Goal: 100% of planted items survive.');
  assert.equal(answer(all), '2 bad');
});

test('the card head counts no line that is not met', () => {
  const html = card(rec(LIVE.notMet)).m;
  assert.doesNotMatch(cardHtml(html), /oc-pw|1 not met/);
});

test('a step with no proof has no Proof tab, and says it needs none', () => {
  const { h } = card(rec(LIVE.waiting)).line(1);
  assert.deepEqual(tabs(h).map(t => t[0]), ['work', 'timeline']);
  assert.doesNotMatch(h, /data-pc|pedit|pcheck/);
  assert.match(h, /Needs no proof: met when its tickets merge\./);
  assert.equal(answer(h), '1 of 1 tickets done');
  assert.match(h, /<span class="lc-dl">Unlocks<\/span><span class="lc-deps"><span><span class="oc-fp fp-wait"[^>]*>[\s\S]*?<\/span><span>Checkout opens in under 2 seconds<\/span>/, 'the step it unlocks, with its mark');
  assert.ok(h.indexOf('Needs no proof') < h.indexOf('lc-tks') && h.indexOf('lc-tks') < h.indexOf('Unlocks'), 'head, sentence, tickets, Unlocks');
});

test('keyboard focus on a line opens its card beside the outcome card, Esc closes it, and so does focus leaving', async () => {
  const dom = makeDom('<div id="root"></div>');
  dom.install();
  globalThis.addEventListener ??= dom.window.addEventListener.bind(dom.window);
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800 });
  const { dispatcher } = await import('../web/core/dispatch.js');
  const { attachCards } = await import('../web/card/hover.js');
  dispatcher.install(dom.document);
  const { m } = card(rec(LIVE.waiting));
  attachCards(() => ({ get: id => (id === 'P' ? m : undefined) }));
  dom.document.getElementById('root').innerHTML = cardHtml(m);
  const rows = [...dom.document.querySelectorAll('.oc-row[data-line]')];
  assert.equal(rows.length, 2, 'each line takes focus');
  assert.ok(rows.every(r => r.getAttribute('tabindex') === '0'));
  const ev = (el, type, extra = {}) => { const e = new dom.window.Event(type, { bubbles: true }); Object.assign(e, extra); el.dispatchEvent(e); return e; };
  const tip = () => dom.document.querySelector('.oc-tk-tip.oc-lt');
  const proofRow = rows.find(r => r.textContent.includes('Checkout'));
  ev(proofRow, 'focusin');
  assert.ok(tip(), 'focus opens the line card');
  assert.match(tip().innerHTML, /<b>Checkout opens in under 2 seconds<\/b>[\s\S]*<b>Work<\/b>[\s\S]*<b>Proof<\/b>[\s\S]*<b>Timeline<\/b>[\s\S]*data-pc/);
  assert.equal(tip().getAttribute('role'), 'tooltip');
  ev(proofRow, 'keydown', { key: 'Escape' });
  assert.equal(tip(), null, 'Esc closes it');
  const plain = rows.find(r => r !== proofRow);
  ev(plain, 'focusin');
  assert.match(tip().innerHTML, /Needs no proof: met when its tickets merge\./, 'the card of the focused line');
  ev(plain, 'focusout', { relatedTarget: null });
  assert.equal(tip(), null, 'focus leaving the line closes it');
  // The panel's controls by keyboard (design review of Check now): Tab from a proof line goes into its panel (the tab, then Edit);
  // Shift+Tab from its first control goes back to the line; Tab from its last goes on past the line. The card stays while focus is in
  // it, keeps the focus when it is drawn again, and closes when focus leaves it, taking its Check now refusal with it.
  const { S } = await import('../web/core/store.js');
  const { refreshLineCard } = await import('../web/card/hover.js');
  // A control the page holds but does not show is passed over (Chrome's checkVisibility; jsdom has none, so it is stubbed here): the
  // line's own ticket links are hidden, so Tab from the card goes on to the next control on the page that shows.
  for (const a of proofRow.querySelectorAll('a[href]')) a.checkVisibility = () => false;
  const TAB = 'button:not([disabled]), a[href], summary, input:not([disabled]), select, textarea, [tabindex="0"]';
  dom.document.getElementById('root').append(Object.assign(dom.document.createElement('button'), { textContent: 'next' }));
  const page = [...dom.document.querySelectorAll(TAB)], after = page.slice(page.indexOf(proofRow) + 1).find(x => !x.checkVisibility);
  assert.ok(after && proofRow.querySelector('a[href]'), 'the line has ticket links, and a control follows them');
  const key = (el, k, shiftKey = false) => { const e = new dom.window.Event('keydown', { bubbles: true, cancelable: true }); Object.assign(e, { key: k, shiftKey }); el.dispatchEvent(e); return e; };
  const active = () => dom.document.activeElement;
  proofRow.focus();
  assert.deepEqual([...tip().querySelectorAll('button')].map(b => b.dataset.act ?? b.dataset.tab), ['work', 'proof', 'pedit:open', 'timeline', 'pcheck:run']);
  assert.ok(key(proofRow, 'Tab').defaultPrevented, 'Tab from the line is taken into its panel');
  assert.equal(active().dataset.tab, 'proof', 'the chosen tab has the focus');
  assert.ok(tip(), 'the card stays while focus is in it');
  assert.ok(key(active(), 'Tab', true).defaultPrevented);
  assert.ok(active() === proofRow, 'Shift+Tab from the first control goes back to the line');
  assert.ok(tip(), 'and the card stays');
  // Three tabs: the panel opened on Proof; a press shows Work, the choice stays through the card's live redraws, the arrow keys, Home
  // and End move between the tabs, and closing the card forgets the choice.
  const chosen = () => tip().querySelector('[aria-selected="true"]').dataset.tab;
  ev(tip().querySelector('[data-tab="proof"]'), 'click');
  assert.equal(chosen(), 'proof', 'a waiting proof opens on Proof');
  ev(tip().querySelector('[data-tab="work"]'), 'click');
  assert.equal(chosen(), 'work', 'a press shows Work');
  assert.match(tip().innerHTML, /<a class="lc-tk"/);
  assert.equal(active().dataset.tab, 'work', 'the focus stays on the tab');
  refreshLineCard();
  assert.equal(chosen(), 'work', 'a live redraw keeps the chosen tab');
  for (const [k, want] of [['ArrowRight', 'proof'], ['ArrowRight', 'timeline'], ['ArrowRight', 'work'], ['ArrowLeft', 'timeline'], ['Home', 'work'], ['End', 'timeline']]) {
    assert.ok(key(active(), k).defaultPrevented, k);
    assert.equal(chosen(), want, k);
    assert.equal(active().dataset.tab, want, `${k}: the focus goes with it`);
  }
  key(active(), 'Escape'); assert.equal(tip(), null);
  proofRow.focus(); ev(proofRow, 'focusin');
  assert.equal(chosen(), 'proof', 'a card opened again starts on its first tab');
  tip().querySelector('[data-act="pcheck:run"]').focus();
  S.pcheck['P:2'] = { busy: true }; refreshLineCard();
  assert.ok(active() === tip(), 'a check on its way (disabled) hands the focus to the card');
  S.pcheck['P:2'] = { msg: 'Could not check: the engine is paused.' }; refreshLineCard();
  assert.match(tip().innerHTML, /<span class="lx-alert" role="alert" data-key="alert">Could not check: the engine is paused\.<\/span>/);
  assert.equal(active().dataset.act, 'pcheck:run', 'the check answered, the focus is back on its button');
  const inBox = [...tip().querySelectorAll(TAB)].filter(x => x.getAttribute('tabindex') !== '-1');
  inBox.at(-1).focus();
  assert.ok(key(active(), 'Tab').defaultPrevented);
  assert.ok(active() === after, 'Tab from the card\'s last control goes on past the line, over its hidden links');
  assert.equal(tip(), null, 'focus leaving the card closes it');
  assert.equal(S.pcheck['P:2'], undefined, 'the refusal goes with the card: opened again, it asks afresh');
  // The pointer's pauses (design review of Check now, second run): the page's tick shuts a card nothing holds, but not while the pointer
  // crosses the gap from the line to its card (on its way to Check now), nor while it rests on the next line before the card switches.
  const { ticker } = await import('../web/card/tick.js');
  const root = dom.document.getElementById('root'), over = el => { dom.setHover(el); if (el) ev(el, 'mouseover'); }, wait = ms => new Promise(r => setTimeout(r, ms));
  active().blur?.(); over(proofRow);
  assert.match(tip().innerHTML, /Checkout opens in under 2 seconds/, 'the pointer on the line opens its card');
  over(root); ticker.run();
  assert.ok(tip(), 'a tick while the pointer crosses from the line to the card leaves the card open');
  over(tip()); ticker.run(); await wait(300);
  assert.ok(tip(), 'the pointer reached the card: it stays, and Check now can be pressed');
  over(plain); ticker.run();
  assert.match(tip().innerHTML, /Checkout opens in under 2 seconds/, 'resting on the next line, a tick leaves the open card until the switch');
  await wait(450);
  assert.match(tip().innerHTML, /Needs no proof: met when its tickets merge\./, 'after the rest the next line\'s card is open');
  dom.setHover(null); ticker.run();
  assert.equal(tip(), null, 'with no pause running, the tick shuts a card nothing holds');
  over(proofRow); over(root); await wait(300);
  assert.equal(tip(), null, 'the pause ends: the pointer left for good, the card is shut');
  // A narrow window (420 px, the live run of the design review of Check now): no room beside the outcome card, so a line's card lies over
  // its other lines. It opens only once the pointer rests on a line: a line the pointer crosses on its way down opens nothing.
  const oc = root.querySelector('.oc'), wide = oc.getBoundingClientRect;
  Object.assign(globalThis, { innerWidth: 420, innerHeight: 900 }); oc.getBoundingClientRect = () => ({ left: 24, right: 396, top: 215, bottom: 600, width: 372, height: 385 });
  over(proofRow);
  assert.equal(tip(), null, 'the pointer only crossing a line opens no card');
  over(plain); await wait(450);
  assert.match(tip().innerHTML, /Needs no proof: met when its tickets merge\./, 'the line it rests on opens its card');
  dom.setHover(null); ticker.run(); over(proofRow); over(root); await wait(450);
  assert.equal(tip(), null, 'a line the pointer left before the rest opens nothing');
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800 }); oc.getBoundingClientRect = wide;
});

test('after a source change no check-in of the earlier source is drawn, and a manual one of the present source is', () => {
  const proof = { target: { comparison: '>=', number: 3, unit: 'count' }, window: null, trigger: { type: 'event', event: 'pr-merged' }, source: { type: 'command', command: 'npm run probe', read: 'ok' }, readOn: 'mini' };
  const edits = [{ by: 'owner', at: d(18), changes: [{ field: 'source', from: { type: 'file', path: 'a.txt', read: 'n' }, to: proof.source }] }];
  const old = { kind: 'value', value: 1, made: d(17), counts: false }, oldManual = { kind: 'value', value: 1, made: d(17) + 60_000, counts: false, manual: true };
  const none = card(rec({ ...LIVE.waiting, proof, checkIns: [old, oldManual], edits })).line(2).h;
  assert.deepEqual(chart(none)?.points ?? [], [], 'no reading of the earlier source');
  assert.equal(answer(none), '– of 3');
  const manual = { kind: 'value', value: 2, made: d(19), counts: false, manual: true };
  const h = card(rec({ ...LIVE.waiting, proof, checkIns: [old, manual], edits })).line(2).h;
  assert.deepEqual(chart(h).points.map(p => [p.v, p.manual]), [[2, true]], 'only the manual check of the present source');
});

test('every fact shows once: the goal, the window, how often, the next check, the reasons, the tickets, Needs and the edits', () => {
  const { l } = card(rec(LIVE.waiting), [['done', 'AST-2', 'Load images when seen'], ['ready', 'AST-3', 'Cache the cart call']]).line(2);
  const proof = on(l, 'proof'), work = on(l, 'work'), once = (h, re, what) => assert.equal(count(h, re), 1, what);
  once(proof, /class="lc-say"/, 'the goal'); once(proof, /Must hold for 7 days/, 'the window');
  once(proof, /Daily at 9:00 AM/, 'how often'); once(proof, /data-mode="soon"/, 'the next check');
  once(proof, /the status page answered 503/, 'the unread reason'); once(proof, /the stream was paused/, 'the skipped reason');
  once(proof, /data-act="pcheck:run"/, 'Check now');
  once(work, /<span class="lc-dl">Needs<\/span>/, 'Needs');
  assert.doesNotMatch(proof, /lc-dl|lc-tks/);
  for (const id of ['AST-2', 'AST-3']) { once(work, new RegExp(`<span class="lc-id">${id}</span>`), `${id} on Work`); assert.doesNotMatch(proof, new RegExp(`lc-id">${id}`), `${id} not on Proof`); }
  assert.doesNotMatch(work, /lc-say|data-pc|pcheck/, 'Work holds no proof');
});

test('the step panel head shows the line number above the title', () => {
  const c = card({ text: TEXT, state: 'open' });
  const { h } = c.line(2);
  assert.match(h, /<span class="lc-n">Proof 2<\/span><b>Checkout opens/);
  assert.match(c.line(1).h, /<span class="lc-n">Proof 1<\/span>/);
});

test('a read proof whose waiting answer is not written yet names its open tickets, and never says its reading is missing', async () => {
  const { setWaiting } = await import('../web/model/waiting.js');
  setWaiting({});
  try {
    const open = card(rec(LIVE.waiting), [['done', 'AST-2', 'Load images when seen'], ['ready', 'AST-3', 'Shrink the script']]).line(2).h;
    assert.match(open, /Waiting on/);
    assert.match(open, /Shrink the script/);
    assert.match(open, /data-tk-link="AST-3"/);
    assert.doesNotMatch(open, /data-tk-link="AST-2"/, 'a done ticket is nothing to wait on');
    assert.doesNotMatch(open, /Being written|first answer|Working out/);
    const none = card(rec(LIVE.waiting)).line(2).h;
    assert.match(none, /Working out what is left/);
    assert.doesNotMatch(none, /first answer/);
  } finally { setWaiting(null); }
});

test('a met proof says Met in words before when it was checked, and no other state does', () => {
  const met = h => (h.match(/class="lx-met">Met</g) ?? []).length;
  assert.equal(met(card(rec(LIVE.met)).line(2).h), 1);
  assert.match(card(rec(LIVE.met)).line(2).h, /lx-met">Met<\/b><\/span><span>Checked/);
  for (const k of ['locked', 'waiting', 'notMet']) assert.equal(met(card(rec(LIVE[k])).line(2).h), 0, k);
});
