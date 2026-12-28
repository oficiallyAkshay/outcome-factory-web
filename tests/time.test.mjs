// Rule 1 (docs/architecture/front-end.md): no time-derived value in markup. Every view draws the same HTML at two clocks an hour
// apart; a relative time or a live duration is an empty [data-since] span that the page's one ticker fills (core/mount.js fillTimes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headHtml, overviewHtml, ticketsHtml } from '../web/views/outcome.js';
import { sheetHtml, ticketPageHtml } from '../web/views/sheet.js';
import { needsHtml, answerFooterHtml, ANSWER_WORDS } from '../web/views/question.js';
import { liveHtml } from '../web/views/status.js';
import * as plan from '../web/views/plan.js';
import * as runs from '../web/views/runs.js';
import * as home from '../web/views/home.js';
import { demoData } from '../web/model/home-data.js';
import * as learning from '../web/views/learning.js';
import { cardHtml as outcomeCard } from '../web/card/view.js';
import { cardModel } from '../web/model/card.js';
import { graphCardHtml as graphCard } from '../web/graph/render.js';
import { outcomes } from '../web/model/outcomes.js';
import { graphData } from '../web/model/graph-data.js';
import { answerFor } from '../web/model/questions.js';
import { ago, duration, greeting, doneAbout } from '../web/model/words.js';
import { timeText, rel, liveTotal } from '../web/ui/time.js';
import { fillTimes } from '../web/core/mount.js';
import { makeDom } from './helpers/dom.mjs';
import { ticketRow } from './helpers/rows.mjs';

const H = 36e5, M = 6e4;
const t0 = new Date(2026, 5, 15, 10, 0, 0).getTime(), t1 = t0 + H; // the same day, a morning apart, so day words and greetings stay
const T = (id, stage, more = {}) => ticketRow(id, undefined, stage, { title: `Ticket ${id} about alpha`, rank: 0, updated: t0 - 2 * H, blockers: [], job: 'build', ...more });
const body = '## Goal\nShip it.\n\n## Done when\n- alpha works (ABC-3)\n';
const tickets = [T('P', 'ready', { body }), T('ABC-3', 'done', { parent: 'P' }), T('ABC-4', 'waiting', { parent: 'P', blockers: ['ABC-5'] }),
  T('ABC-5', 'running', { parent: 'P', lane: 'main' }), T('ABC-6', 'held', { parent: 'P' }), T('ABC-7', 'stopped', { parent: 'P' })];
const R = (ticket, state, ago_, took) => ({ id: `${ticket}#1`, ticket, job: 'build', lane: 'main', state, started: t0 - ago_, ended: took == null ? null : t0 - ago_ + took });
const rs = [R('ABC-5', 'running', 5 * M, null), R('ABC-3', 'done', 3 * H, 10 * M), R('ABC-7', 'failed', 2 * H, 4 * M)];
const detailD = { id: 'ABC-4', title: 'Four', stage: 'waiting', blockers: ['ABC-5'], updated: t0 - 5e4, runs: [{ state: 'failed', started: t0 - 1e6, ended: t0 - 9e5 }],
  entries: [{ kind: 'question', round: 1, at: t0 - 6e4, body: { text: 'Blue or red?', choices: ['Blue', 'Red'] } }, { kind: 'answer', round: 1, at: t0 - 3e4, body: { text: 'Blue' } },
    { kind: 'question', round: 2, at: t0 - 1e4, body: { text: 'More?' } }] };
const ctx = { byId: Object.fromEntries(tickets.map(t => [t.id, t])) };
const byId = ctx.byId;
const outsAt = now => outcomes(tickets, { now, runs: rs, avgMs: 10 * M });
const byOutOf = outs => Object.fromEntries(outs.map(o => [o.id, o]));

// Every surface that draws a time, drawn at a clock.
const surfaces = now => {
  const outs = outsAt(now), byOut = byOutOf(outs), o = outs.find(x => x.id === 'P'), detail = { 'ABC-4': detailD };
  const asks = o.asks.map(t => ({ t, q: { round: 2, body: { text: 'More?' } }, at: t0 - 1e5, outcome: o }));
  const g = graphData(outs, { now, ctx: { asking: null, reading: new Map(), paused: false } });
  const gf = graphData(outs, { now, focus: 'P', ctx: { asking: null, reading: new Map(), paused: false } });
  return {
    head: [headHtml(o, 'overview', 2, { now, byOut })], overview: [overviewHtml(o, { detail, runs: rs, now, seen: t0 - 1e7, byOut })],
    tickets: [ticketsHtml(o, { sel: 'ABC-4', filter: 'all', runs: rs, now })],
    sheet: [sheetHtml(detailD, { now, ctx }), ticketPageHtml(detailD, { id: 'ABC-4', t: tickets[2], now, ctx })],
    needs: [needsHtml(asks, { sel: 'ABC-4', detail, now, answered: [{ id: 'X', at: t0 - 1e5, question: 'Q', text: 'T' }] })],
    runsPage: [runs.outcomeActivityHtml(o, { details: detail, runs: rs, now, byId })],
    plan: [plan.planTabHtml(o, { runs: rs, now, slots: 2 })],
    home: [home.homeHtml(demoData(now), { now })],
    learning: [learning.learningHtml([{ id: 'a', text: 'Ask first', scope: 'all', status: 'proposed', sources: [], at: t0 - 864e5 }], { now })],
    graph: [...g.nodes.map(n => graphCard(n)), ...gf.nodes.map(n => graphCard(n))],
    card: [outcomeCard(cardModel(o, byOut, { ctx: { asking: null, reading: new Map(), paused: false } })), outcomeCard(cardModel({ ...o, reached: true, ongoing: false, updated: t0 - 3 * H }, byOut, { ctx: { asking: null, reading: new Map(), paused: false } }))],
    live: [liveHtml('offline', 1e12), liveHtml('live', null)],
  };
};

// The text a reader sees, with the chart geometry and axis labels taken out.
const words = h => h.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/ style="[^"]*"/g, '').replace(/\d{1,2}(?::\d\d)? [AP]M|\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|noon)\b/g, 'T').replace(/<span(?: class="[^"]*")?>T<\/span>/g, '').replace(/<span(?: class="[^"]*")?>T<\/span>/g, '');
// A timeline's x axis (the runs page, the burndown, the plan forecast, Home's timeline) is a window that ends at now, so its geometry slides with the
// clock by design; those two still hold no relative text, and everything else in them is the same (checked below on the words).
// Home's axis labels, the end-of-work time and the data-now moment the hover line reads: which labels fit, and the clock time they name, move with the clock.
const AXIS = /<i>[^<]*<\/i>|<i style="[^"]*">[^<]*<\/i>|<strong[^>]*>[^<]*<\/strong>/g;
const SLIDING = new Set(['runsPage', 'plan', 'home']); // Home's timeline starts at now, so its hours and its clock times slide too
for (const name of Object.keys(surfaces(t0))) {
  test(`${name}: the same data draws the same HTML at two clocks an hour apart`, () => {
    const a = surfaces(t0)[name], b = surfaces(t1)[name];
    assert.ok(a.every(h => typeof h === 'string' && h.length > 10));
    if (!SLIDING.has(name)) assert.deepEqual(b, a);
    else if (name === 'home') assert.deepEqual(b.map(h => words(h.replace(AXIS, '').replace(/ data-now="\d+"/g, ''))), a.map(h => words(h.replace(AXIS, '').replace(/ data-now="\d+"/g, ''))), 'the axis labels slide with the clock; the rest is the same');
    else assert.deepEqual(b.map(words), a.map(words));
    for (const h of a) assert.doesNotMatch(h, /\b\d+ ?(?:s|min|h|d|days?) ago\b|\bJust now\b|\bjust now\b|Running \d+ min/i, 'no relative time as text');
  });
}

test('a time is a span with a moment and a mode, and the markup holds the moment only', () => {
  assert.equal(rel(5, 'dur'), '<span class="tm" data-since="5" data-mode="dur"></span>');
  assert.match(surfaces(t0).overview[0], /data-since="\d+" data-mode="(ago|dur)"><\/span>/);
});

test('the ticker fills "Just now", "12 min" and "3 h ago" and counts them on', () => {
  const { document: d } = makeDom(`<div id=r>${rel(1000, 'ago')}|${rel(1000, 'dur')}|${rel(1000, 'for')}</div>`);
  const r = d.getElementById('r');
  fillTimes(r, 1000 + 10 * 1000);
  assert.deepEqual([...r.querySelectorAll('.tm')].map(x => x.textContent), ['Just now', '10 s', '0:10']);
  fillTimes(r, 1000 + 12 * M);
  assert.deepEqual([...r.querySelectorAll('.tm')].map(x => x.textContent), ['12 min ago', '12 min', '12:00']);
  fillTimes(r, 1000 + 3 * H);
  assert.deepEqual([...r.querySelectorAll('.tm')].map(x => x.textContent), ['3 h ago', '3 h 0 min', '3:00:00']);
  assert.equal(fillTimes(r, 1000 + 3 * H), 0, 'nothing changed: nothing written');
  assert.equal(timeText(0, 'ago', 12 * M), '12 min ago');
  assert.equal(ago(10 * 1000), 'Just now'); assert.equal(duration(12 * M), '12 min');
});

test('a total over runs that still go counts on; one that ended is plain text', () => {
  const { document: d } = makeDom(`<div id=r>${liveHtml('offline', 0)}</div>`);
  assert.match(d.getElementById('r').textContent, /Not answering/);
  const html = liveTotal(10 * M, [t0 - 5 * M]); // one run still going on top of 10 minutes that ended
  assert.match(html, /data-mode="sum" data-base="\d+" data-n="1"/);
  const { document: e } = makeDom(`<div id=r>${html.match(/<span class="tm" data-since="\d+" data-mode="sum"[^>]*><\/span>/)[0]}</div>`);
  const r = e.getElementById('r');
  fillTimes(r, t0); const a = r.textContent;
  fillTimes(r, t0 + 10 * M); assert.notEqual(r.textContent, a);
});

test('the reader\'s own time zone: an ETA and the greeting use the local clock, not a fixed zone', () => {
  assert.equal(greeting(new Date(2026, 11, 8, 9, 30).getTime()), 'Good morning');
  assert.equal(greeting(new Date(2026, 11, 8, 23, 30).getTime()), 'Good evening');
  const at = new Date(2026, 11, 8, 16, 30).getTime();
  assert.equal(doneAbout(at, new Date(2026, 11, 8, 9).getTime()), '4:30 PM');
  assert.match(doneAbout(at + 864e5, new Date(2026, 11, 8, 9).getTime()), /^Wed 4:30 PM$/);
});

test('answer refusals are codes in the controller and logic; the view has the words', () => {
  const q = { round: 1, body: { text: 'Pick?', choices: ['A', 'B'] } };
  const codes = [answerFor(q, undefined, '').error, answerFor({ round: 1, body: { text: 'Q?' } }, undefined, '').error, answerFor(null).error];
  assert.deepEqual(codes, ['pick-one', 'write-answer', 'no-question']);
  for (const c of codes) assert.ok(ANSWER_WORDS[c], c);
  const html = answerFooterHtml({ t: { id: 'X' }, q }, { sent: { id: 'X', err: true, code: 'pick-one' } });
  assert.match(html, /<span class="msg-err">Pick an option or write an answer\.<\/span>/);
  assert.match(answerFooterHtml({ t: { id: 'X' }, q }, { sent: { id: 'X', err: true, msg: 'Could not send: x' } }), /Could not send: x/);
});

test('a ticket why is a code with its facts; the sheet has the sentence', () => {
  const d = { id: 'H', title: 'H', stage: 'held', entries: [], updated: t0 };
  const at = (why) => sheetHtml(d, { now: t0, ctx, why });
  assert.match(at({ code: 'wait-check' }), /Waits on a check: a merge, tests or a rate limit/);
  assert.match(at({ code: 'answer-in' }), /Your answer is in\. It continues at the next check\./);
  assert.match(at({ code: 'answer-paused' }), /no longer paused/);
  assert.match(at({ code: 'step-wait', step: 'build', error: 'rate limit; try later', retryAt: new Date(2026, 5, 15, 15, 5).getTime() }), /The build step waits on a check: rate limit\. It tries again at 3:05 PM\./);
  assert.match(at({ code: 'engine', text: 'waits for a slot' }), /Waits for a slot\./);
  assert.match(at({ code: 'explain', text: 'Because.' }), /Because\./);
});
