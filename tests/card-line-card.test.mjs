// The line card: hovering or focusing a Done-when line opens one card beside the outcome card. A line with a typed proof shows its
// head, the stage track (Build, Prove, Met), then its stage now: locked, the line's tickets and what it proves after them; waiting, met
// or not met, the target with its window and trigger, and the check-ins as cells with the reason of each skipped or unread one.
// Every case reads the engine's live shape (tests/fixtures/typed-proof-live.json: typedView of GET /api/tickets/:id).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml, lineCardHtml } from '../web/card/view.js';
import { cardModel } from './helpers/ctx.mjs';

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8'));
const T = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', updated: 1, ...extra });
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
  return { m, line: n => { const l = m.lines.find(x => x.text === recs[n - 1].text); return { l, h: lineCardHtml(l, NOW) }; } };
}
// The two tabs as [classes (sel is "on"), name, words]; a press changes which one shows.
const track = h => [...h.matchAll(/<button type="button" role="tab" class="lc-sg([a-z ]*)"[^>]*><b>([^<]+)<\/b>([^<]*)<\/button>/g)].map(x => [x[1].trim().split(' ').filter(Boolean).map(c => (c === 'sel' ? 'on' : c)).join(' '), x[2], x[3]]);
const cells = h => [...h.matchAll(/<span class="lc-c ([a-z]+)"><i>([^<]*)<\/i><em>([^<]*)<\/em><\/span>/g)].map(x => [x[1], x[2], x[3]]);
// A measured number over a window is a chart, not cells: its points as [ok or no, value].
const points = h => [...h.matchAll(/<span class="lc-pt( no)?(?: manual)?" style="[^"]*" title="([^"]*?) · /g)].map(x => [x[1] ? 'no' : 'ok', x[2]]);
const notes = h => [...h.matchAll(/<span class="(skip|un)"(?: data-at="\d+")?><b>([^<]+)<\/b> · <span class="lc-val">([^<]+)<\/span><\/span>/g)].map(x => [x[1], x[2], x[3]]);
const mark = h => h.match(/^<span class="lc-h"><span class="oc-fp ([a-z-]+)" role="img" aria-label="([^"]+)">/)?.slice(1);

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
  assert.match(wt.h, /\d+ of \d+ passes|held for|1 passing check/, 'its running count shows');
  const mt = card(rec({ ...LIVE.met, lock: { locked: false, waitsFor: 2 } }), [['ready', 'AST-2', 'a'], ['running', 'AST-3', 'b']]).line(2);
  assert.match(mt.h, /waits for 2 tickets/, 'a met proof with 2 open tickets says it waits for 2 tickets');
  assert.equal(card({ text: TEXT, state: 'open', proof: LIVE.waiting.proof }).line(2).l.proof, 'waiting', 'its tickets done: waiting');
  assert.equal(card({ text: TEXT, state: 'open', proof: LIVE.waiting.proof, typedProof: { ...LIVE.waiting, state: 'late' } }).line(2).l.proof, 'waiting', 'a state the engine no longer sends reads as waiting');
  const src = ['web/model/card.js', 'web/model/outcomes.js', 'web/ui/marks.js', 'web/card/view.js'].map(f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
  assert.doesNotMatch(src, /'needs proof'|'checking'|'late'|'failed or late'|fp-chk|pstate|\.samples\b/, 'no old proof state is left in the card or its model');
});

test('locked: the card opens on Build with the tickets as links; Prove holds "waits for N tickets" and what it proves after them', () => {
  const { l } = card(rec(LIVE.locked), [['done', 'AST-2', 'Load images when seen'], ['running', 'AST-3', 'Cache the cart call'], ['ready', 'AST-4', 'Drop the old script']]).line(2);
  const h = lineCardHtml(l, NOW), p = lineCardHtml(l, NOW, null, 'prove');
  assert.deepEqual(mark(h), ['fp-lock', 'Proof locked']);
  assert.deepEqual(track(h), [['on', 'Build', '1 of 3 done'], ['', 'Prove', 'waits for 2 tickets']]);
  assert.deepEqual([...h.matchAll(/<a class="lc-tk" href="#\/ticket\/([^"]+)"[^>]*>[\s\S]*?<span class="lc-id">([^<]+)<\/span>/g)].map(x => [x[1], x[2]]), [['AST-2', 'AST-2'], ['AST-3', 'AST-3'], ['AST-4', 'AST-4']], 'each ticket is a link to it');
  assert.doesNotMatch(h, /Then prove|lc-lock/, 'what it proves is on the Prove tab only');
  assert.match(p, /<span class="lc-lock"><svg[^>]*>[\s\S]*?<\/svg><span>Then prove: <b>&lt; 2 seconds<\/b> for 7 days<\/span>/);
  assert.deepEqual(track(p), [['', 'Build', '1 of 3 done'], ['on', 'Prove', 'waits for 2 tickets']]);
  assert.doesNotMatch(p + h, /Check-ins|Next check|lc-c /, 'no check-in and no next check while locked');
  assert.doesNotMatch(p, /lc-tks/, 'the tickets show once, on Build');
});

test('Build shows the tickets at every stage; the card opens on Prove unless the proof is locked; no Met tab is left', () => {
  for (const [k, stage] of [['waiting', 'prove'], ['met', 'prove'], ['notMet', 'prove']]) {
    const { l } = card(rec(LIVE[k]), [['done', 'AST-2', 'Load images when seen'], ['ready', 'AST-3', 'Cache the cart call']]).line(2);
    const h = lineCardHtml(l, NOW), b = lineCardHtml(l, NOW, null, 'build');
    assert.match(h, new RegExp(`aria-labelledby="lc-tab-${stage}"`), `${k} opens on ${stage}`);
    assert.doesNotMatch(h, /lc-tks/);
    assert.equal([...b.matchAll(/<a class="lc-tk" /g)].length, 2, `${k}: Build lists its tickets, each a link`);
    assert.doesNotMatch(b, /lc-big|lc-c |Next check/, `${k}: Build holds no proof`);
    assert.deepEqual(track(h).map(t => t[1]), ['Build', 'Prove']);
    assert.doesNotMatch(h + b, /Met<\/b>|>Met</, 'no Met tab');
    assert.match(b, /<button type="button" role="tab" class="lc-sg[^"]*" id="lc-tab-build"[^>]*aria-selected="true"/);
  }
  const { l } = card(rec(LIVE.waiting), []).line(2);
  assert.match(lineCardHtml(l, NOW, null, 'build'), /No tickets yet/);
});

test('waiting: the target, its window and trigger once, the check-ins as a chart, a skipped and an unread one with their reasons', () => {
  const { h } = card(rec(LIVE.waiting)).line(2);
  assert.deepEqual(mark(h), ['fp-wait', 'Waiting for proof']);
  assert.deepEqual(track(h), [['past', 'Build', '1 of 1 done'], ['on', 'Prove', '4 of 8 passes']], 'held since the Dec 14 check-in: a skipped or unread one never breaks the run');
  assert.match(h, /<span class="lc-say"><span class="lc-gw">Goal:<\/span> <b class="lc-big">&lt; 2 seconds<\/b>, checked 8 times<\/span>/, 'the goal, never the status');
  assert.doesNotMatch(h, /status\.example\.com|daily at|Why 7 days/, 'where and when it is read stays out');
  assert.deepEqual(points(h), [['ok', '1.7 s'], ['ok', '1.8 s'], ['ok', '1.6 s'], ['ok', '1.9 s']], 'oldest on the left; a skipped or unread one has no point');
  assert.match(h, /<span class="lc-lim"[^>]*>limit 2 s<\/span>/, 'the limit is drawn and named');
  assert.deepEqual(notes(h), [['un', 'Unread 2d ago', 'the status page answered 503'], ['skip', 'Skipped 3d ago', 'the stream was paused']], 'each reason, the newest first');
  assert.doesNotMatch(h, /next in 23h/, 'the next check is not told a second time under the chart');
  assert.equal((h.match(/Next check at Dec 20, 9:00 AM/g) ?? []).length, 1, 'the next check stands once, in the facts, in Eastern');
  assert.equal((h.match(/7 days/g) ?? []).length, 1, 'the window shows once, in the proof facts: Must hold for 7 days');
  assert.doesNotMatch(h, /lc-st|Waiting for proof ·|Tickets/, 'no state phrase and no ticket list: the track says both');
});

test('met: the Met stage holds the day, the points are all in, and no next check', () => {
  const { h } = card(rec(LIVE.met)).line(2);
  assert.deepEqual(mark(h), ['fp-ok', 'Met with proof']);
  assert.deepEqual(track(h), [['past', 'Build', '1 of 1 done'], ['past on', 'Prove', 'met Dec 19']]);
  assert.equal(points(h).length, 4);
  assert.doesNotMatch(h, /Next check/);
});

test('not met: the Prove stage is red, the miss is a red point with its value', () => {
  const { h } = card(rec(LIVE.notMet)).line(2);
  assert.deepEqual(mark(h), ['fp-bad', 'Proof not met']);
  assert.deepEqual(track(h), [['past', 'Build', '1 of 1 done'], ['bad on', 'Prove', 'not met']]);
  assert.match(h, /Goal:<\/span> <b class="lc-big">&lt; 2 seconds/);
  assert.ok(points(h).some(p => p[0] === 'no' && p[1] === '2.4 s'), 'the miss keeps its point');
});

test('a yes target, an event trigger, a machine and no check-in yet read in words', () => {
  const proof = { target: 'yes', window: null, trigger: { type: 'event', event: 'pr-merged' }, source: { type: 'command', command: 'npm run probe', read: 'ok' }, readOn: 'mini' };
  const { h } = card(rec({ ...LIVE.waiting, proof, checkIns: [] })).line(2);
  assert.doesNotMatch(h, /lc-big|npm run probe/, 'a yes goal has no number, and the source stays out');
  assert.deepEqual(track(h)[1], ['on', 'Prove', '1 passing check']);
  assert.match(h, /lc-c due/, 'empty cells show the shape before any check');
  assert.equal(cells(h).length, 1, 'one pass meets it: one cell');
  assert.match(h, /lc-cells one/, 'a lone cell fills the row');
  assert.doesNotMatch(h, />Check-ins</, 'no heading over the cells');
  const yes = card(rec({ ...LIVE.met, proof, checkIns: [{ kind: 'value', value: true, made: d(18), counts: true }, { kind: 'value', value: false, made: d(17), counts: true }] })).line(2).h;
  assert.deepEqual(cells(yes).map(c => c.slice(0, 2)), [['ok', 'yes'], ['no', 'no']]);
});

test('long text shows once, clipped, and opens on request; a short name stands in for it when the engine sends one', () => {
  const what = 'The read job stores a reading at every age and each view shows it as sketched, with a floor note where a figure is withheld.';
  const l = card(rec(LIVE.waiting)).line(2).l;
  l.card.what = what;
  const h = lineCardHtml(l, NOW);
  assert.equal(h.split(what).length, 2, 'the sentence is there once');
  assert.match(h, /<details class="lc-more lc-what" data-k="what"><summary><span>/);
  l.card.spec = { ...l.card.spec, measure: 'views show the readings' };
  assert.match(lineCardHtml(l, NOW), /Goal:<\/span> <b class="lc-big">&lt; 2 seconds<\/b> views show the readings, checked 8 times<\/span><details class="lc-more lc-full fold"[^>]*><summary>Full check<\/summary>/);
});

test('a count to reach reads 2/3 in each cell, and a very long window draws four rows and counts the rest', () => {
  const proof = { ...LIVE.waiting.proof, target: { comparison: '>=', number: 3, unit: 'count' }, window: { count: 30, unit: 'days', reason: 'a month' } };
  const { h } = card(rec({ ...LIVE.waiting, proof, checkIns: [{ kind: 'value', value: 2, made: d(19), counts: true }] })).line(2);
  assert.deepEqual(cells(h)[0].slice(0, 2), ['no', '2']);
  assert.match(h, /<span class="lc-of">out of 3<\/span>/, 'the denominator once');
  assert.equal(cells(h).filter(c => c[0] === 'due').length, 28);
  assert.equal(cells(h).at(-1)[1], '+4');
});

test('bytes read in MB, a unit the measure repeats is left out, and a zero goal reads as the good state', () => {
  const goal = h => h.match(/<span class="lc-say">(.*?)<\/span>(?=<)/)[1].replace(/<[^>]+>/g, '');
  const draw = (target, measure, value, window = LIVE.waiting.proof.window) => card(rec({ ...LIVE.waiting, proof: { ...LIVE.waiting.proof, target, measure, window }, checkIns: [{ kind: 'value', value, made: d(19), counts: true }] })).line(2).h;
  const mem = draw({ comparison: '<=', number: 157286400, unit: 'bytes' }, 'of memory held', 125829120);
  assert.match(goal(mem), /^Goal: ≤ 150 MB of memory held,/);
  assert.deepEqual(points(mem), [['ok', '120 MB']]);
  assert.match(goal(draw({ comparison: '<=', number: 5, unit: 'minutes' }, 'minutes for the longest spell to end', 1.9171)), /^Goal: ≤ 5 minutes for the longest spell to end,/);
  assert.match(goal(draw({ comparison: '>=', number: 54, unit: 'count' }, 'of 60 supplier rows are right', 23)), /^Goal: at least 54 of 60 supplier rows are right,/);
  assert.match(goal(draw({ comparison: '>=', number: 90, unit: 'percent' }, 'of duties are right', 44)), /^Goal: at least 90% of duties are right,/);
  assert.match(goal(draw({ comparison: '>=', number: 100, unit: 'percent' }, 'of cards carry a label', 40)), /^Goal: 100% of cards carry a label,/);
  const zero = { comparison: '=', number: 0, unit: 'count' };
  const no = draw(zero, 'items wrongly removed', 0);
  assert.match(goal(no), /^Goal: No items wrongly removed,/);
  assert.deepEqual(cells(no)[0].slice(0, 2), ['ok', 'none']);
  const all = draw(zero, 'of planted items survive', 2);
  assert.match(goal(all), /^Goal: 100% of planted items survive,/);
  assert.deepEqual(cells(all)[0].slice(0, 2), ['no', '2 bad']);
  // The hover words of a passed zero say what was read, not a bare number.
  const say = h => JSON.parse(h.match(/data-pc="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')).pts.map(x => x.say);
  assert.match(say(no)[0], /^0 found · .* Eastern · passed$/);
});

test('the card head says how many lines wait for proof and how many are not met', () => {
  const html = card(rec(LIVE.notMet)).m;
  assert.match(cardHtml(html), /<div class="oc-pw">1 of 2 lines waits for proof · <b>1 not met<\/b> · next check Dec 20, 9:00 AM<\/div>/);
});

test('a line with no proof has no track, and says it needs none', () => {
  const { h } = card(rec(LIVE.waiting)).line(1);
  assert.doesNotMatch(h, /lc-trk|Check-ins|lc-big/);
  assert.match(h, /<span class="lc-nx">Needs no proof: met when its tickets merge\.<\/span>/);
  assert.match(h, /<span class="lc-st">1 of 1 tickets done<\/span>/);
  assert.match(h, /<span class="lc-dl">Unlocks<\/span><span class="lc-deps"><span><span class="oc-fp fp-wait"[^>]*>[\s\S]*?<\/span><span>Checkout opens in under 2 seconds<\/span>/, 'the line it unlocks, with its mark');
  assert.ok(h.indexOf('Needs no proof') < h.indexOf('Unlocks') && h.indexOf('Unlocks') < h.indexOf('Tickets'), 'head, sentence, Unlocks, Tickets');
});

test('keyboard focus on a line opens its card beside the outcome card, Esc closes it, and so does focus leaving', async () => {
  const dom = makeDom('<div id="root"></div>');
  dom.install();
  globalThis.addEventListener ??= dom.window.addEventListener.bind(dom.window);
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800 });
  const { dispatcher } = await import('../web/core/dispatch.js');
  const { attachCards } = await import('../web/card/hover.js');
  const { hear } = await import('../web/core/did.js');
  dispatcher.install(dom.document);
  const { m } = card(rec(LIVE.waiting));
  attachCards(() => ({ get: id => (id === 'P' ? m : undefined) }));
  dom.document.getElementById('root').innerHTML = cardHtml(m);
  const heard = []; const stop = hear(n => heard.push(n));
  const rows = [...dom.document.querySelectorAll('.oc-row[data-line]')];
  assert.equal(rows.length, 2, 'each line takes focus');
  assert.ok(rows.every(r => r.getAttribute('tabindex') === '0'));
  const ev = (el, type, extra = {}) => { const e = new dom.window.Event(type, { bubbles: true }); Object.assign(e, extra); el.dispatchEvent(e); return e; };
  const tip = () => dom.document.querySelector('.oc-tk-tip.oc-lt');
  const proofRow = rows.find(r => r.textContent.includes('Checkout'));
  ev(proofRow, 'focusin');
  assert.ok(tip(), 'focus opens the line card');
  assert.match(tip().innerHTML, /<b>Checkout opens in under 2 seconds<\/b>[\s\S]*<b>Build<\/b>[\s\S]*<b>Prove<\/b>[\s\S]*lc-graph/);
  assert.equal(tip().getAttribute('role'), 'tooltip');
  assert.deepEqual(heard, ['line-card'], 'a proof line\'s card tells a waiting walkthrough step');
  ev(proofRow, 'keydown', { key: 'Escape' });
  assert.equal(tip(), null, 'Esc closes it');
  const plain = rows.find(r => r !== proofRow);
  ev(plain, 'focusin');
  assert.match(tip().innerHTML, /Needs no proof: met when its tickets merge\./, 'the card of the focused line');
  assert.deepEqual(heard, ['line-card'], 'a line with no proof does not count');
  ev(plain, 'focusout', { relatedTarget: null });
  assert.equal(tip(), null, 'focus leaving the line closes it');
  // The card's controls by keyboard (design review of Check now): Tab from a proof line goes into its card (Edit, then Check now);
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
  assert.deepEqual([...tip().querySelectorAll('button')].map(b => b.dataset.act ?? b.dataset.tab), ['pedit:open', 'build', 'prove', 'pcheck:run']);
  assert.ok(key(proofRow, 'Tab').defaultPrevented, 'Tab from the line is taken into its card');
  assert.equal(active().dataset.act, 'pedit:open', 'the card\'s first control has the focus');
  assert.ok(tip(), 'the card stays while focus is in it');
  assert.ok(key(active(), 'Tab', true).defaultPrevented);
  assert.ok(active() === proofRow, 'Shift+Tab from the first control goes back to the line');
  assert.ok(tip(), 'and the card stays');
  // Build and Prove: the card opened on Prove; a press shows Build, the choice stays through the card's live redraws, the arrow keys
  // move between the tabs, and closing the card forgets the choice.
  assert.equal(tip().querySelector('[aria-selected="true"]').dataset.tab, 'prove', 'a waiting proof opens on Prove');
  ev(tip().querySelector('[data-tab="build"]'), 'click');
  assert.equal(tip().querySelector('[aria-selected="true"]').dataset.tab, 'build', 'a press shows Build');
  assert.match(tip().innerHTML, /<a class="lc-tk"/);
  assert.equal(active().dataset.tab, 'build', 'the focus stays on the tab');
  refreshLineCard();
  assert.equal(tip().querySelector('[aria-selected="true"]').dataset.tab, 'build', 'a live redraw keeps the chosen tab');
  assert.ok(key(active(), 'ArrowRight').defaultPrevented);
  assert.equal(tip().querySelector('[aria-selected="true"]').dataset.tab, 'prove', 'the arrow key moves to Prove');
  assert.ok(key(active(), 'ArrowLeft').defaultPrevented);
  assert.equal(tip().querySelector('[aria-selected="true"]').dataset.tab, 'build', 'and back to Build');
  key(active(), 'Escape'); assert.equal(tip(), null);
  proofRow.focus(); ev(proofRow, 'focusin');
  assert.equal(tip().querySelector('[aria-selected="true"]').dataset.tab, 'prove', 'a card opened again starts on the stage now');
  tip().querySelector('[data-act="pcheck:run"]').focus();
  S.pcheck['P:2'] = { busy: true }; refreshLineCard();
  assert.ok(active() === tip(), 'Checking… (disabled) hands the focus to the card');
  S.pcheck['P:2'] = { msg: 'Could not check: the engine is paused.' }; refreshLineCard();
  assert.match(tip().innerHTML, /<span class="lc-nx" role="alert">Could not check: the engine is paused\.<\/span>/);
  assert.equal(active().dataset.act, 'pcheck:run', 'the check answered, the focus is back on its button');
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
  stop();
});

test('after a source change no check-in of the earlier source is drawn, and a manual one of the present source is', () => {
  const proof = { target: { comparison: '>=', number: 3, unit: 'count' }, window: null, trigger: { type: 'event', event: 'pr-merged' }, source: { type: 'command', command: 'npm run probe', read: 'ok' }, readOn: 'mini' };
  const edits = [{ by: 'owner', at: d(18), changes: [{ field: 'source', from: { type: 'file', path: 'a.txt', read: 'n' }, to: proof.source }] }];
  const old = { kind: 'value', value: 1, made: d(17), counts: false }, oldManual = { kind: 'value', value: 1, made: d(17) + 60_000, counts: false, manual: true };
  const none = card(rec({ ...LIVE.waiting, proof, checkIns: [old, oldManual], edits })).line(2).h;
  assert.equal(cells(none).filter(c => c[0] !== 'due').length, 0, 'no cell of the earlier source');
  assert.match(none, /lc-c due/, 'the next check shows, as for a new proof');
  const manual = { kind: 'value', value: 2, made: d(19), counts: false, manual: true };
  const h = card(rec({ ...LIVE.waiting, proof, checkIns: [old, manual], edits })).line(2).h;
  assert.deepEqual(cells(h).filter(c => c[0] !== 'due').map(c => c[1]), ['2'], 'only the manual check of the present source');
});

test('every fact the card showed before is still on it once: the goal, the window, the passes, the next check, the reasons, the tickets, Needs and Unlocks', () => {
  const { l } = card(rec(LIVE.waiting), [['done', 'AST-2', 'Load images when seen'], ['ready', 'AST-3', 'Cache the cart call']]).line(2);
  const prove = lineCardHtml(l, NOW, null, 'prove'), build = lineCardHtml(l, NOW, null, 'build'), once = (h, re, what) => assert.equal((h.match(re) ?? []).length, 1, what);
  once(prove, /Goal:<\/span>/, 'the goal'); once(prove, /Must hold for 7 days|7 days/, 'the window');
  once(prove, /\d+ of 8 passes/, 'the passes so far (on the Prove tab)'); once(prove, /Next check at Dec 20, 9:00 AM/, 'the next check');
  once(prove, /the status page answered 503/, 'the unread reason'); once(prove, /the stream was paused/, 'the skipped reason');
  assert.match(prove, /data-pc="[^"]*limit/, 'the limit and every reading are in the chart'); assert.match(prove, /Check now/, 'Check now');
  assert.match(prove, /<span class="lc-dl">Needs<\/span>/); once(build, /<span class="lc-dl">Needs<\/span>/, 'Needs');
  for (const id of ['AST-2', 'AST-3']) { once(build, new RegExp(`<span class="lc-id">${id}</span>`), `${id} on Build`); assert.doesNotMatch(prove, new RegExp(`lc-id">${id}`), `${id} not on Prove`); }
  assert.doesNotMatch(build, /Goal:|lc-pc|Check now/, 'Build holds no proof');
  const met = lineCardHtml(card(rec(LIVE.met)).line(2).l, NOW, null, 'prove');
  once(met, /met Dec 19/, 'met, with its day, only on the Prove tab'); assert.doesNotMatch(met, /Next check|>Met</);
});
