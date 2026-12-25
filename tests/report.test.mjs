// The done report in the graph's outcome pane: a finished outcome shows its report, the Impact tab shows live values with their
// read times, a cancelled outcome shows the short report with no Impact tab, and no report yet is an empty state, not an error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { load } from '../web/ctl/load.js';
import { finished, reportTabs, reportTab, headFacts, measureValue, sourcesLine, timelineKind } from '../web/model/report.js';
import { reportPaneHtml } from '../web/views/report.js';
import { makeEnv, engineRoutes, T } from './fe-env.mjs';

const at = s => new Date(Date.UTC(2026, 11, 7, 12) - s * 1000).toISOString();
const full = {
  outcome: 'P', kind: 'full', at: at(0), title: 'Publish the tool', started: at(9 * 86400), ended: at(0), buildingMs: 2 * 86400e3,
  achieved: 'Nobody could install it. Now anyone can.', missed: [{ text: 'The site is not published.', line: 'site' }],
  changed: { releases: [{ package: 'tool', version: '0.1.0' }] },
  lines: [{ key: 'site', text: 'Has a site', state: 'met', evidence: 'The site answers.' }],
  impact: [
    { group: 'Use', label: 'Downloads from npm', value: 1234, unit: 'downloads', source: { kind: 'npm', ref: 'tool' }, read: at(60), stale: false },
    { group: 'Use', label: 'GitHub stars', value: 9, unit: 'stars', source: { kind: 'github', ref: 'o/tool' }, read: at(3 * 86400), stale: true, error: 'gh: timed out' },
  ],
  fixes: [{ text: 'A fix' }],
};
const short = { outcome: 'C', kind: 'short', at: at(0), why: 'You cancelled it: the phone already does this.', done: ['The forecast is read.'], left: ['The widget.'] };

test('an outcome is finished when it was reached or cancelled, never when ongoing or open', () => {
  assert.equal(finished({ reached: true }), true);
  assert.equal(finished({ reached: false, head: { cancelled: true } }), true);
  assert.equal(finished({ reached: false, head: {} }), false);
  assert.equal(finished({ reached: true, ongoing: true }), false);
});

test('a full report has an Impact tab; a short report has none', () => {
  assert.deepEqual(reportTabs(full).map(t => t[0]), ['overview', 'impact', 'fixes']);
  assert.deepEqual(reportTabs(short).map(t => t[0]), ['overview']);
  assert.equal(reportTab(short, 'impact'), 'overview', 'an Impact address on a short report lands on Overview');
  assert.equal(headFacts(short).word, 'Stopped');
  assert.match(headFacts(full).facts.join(' • '), /Took 9 days • 2 days of building • Released tool 0\.1\.0/);
});

test('the Impact tab shows each live value with the time it was read, and a stale one says it was not read now', () => {
  const html = reportPaneHtml({ id: 'P', title: 'P', reached: true }, { state: 'ok', data: full }, 'impact');
  assert.match(html, /Downloads from npm<\/td><td class="n"[^>]*>1,234</);
  assert.match(html, new RegExp(`Read <span class="tm" data-since="${Date.parse(full.impact[0].read)}"`), 'a fresh value shows when it was read');
  assert.match(html, /Not read now, last read /, 'a value whose source failed says so, with its last read');
  assert.match(html, /From npm and GitHub/);
  assert.equal(measureValue({ value: 97, unit: '%' }), '97%');
  assert.equal(sourcesLine([{ source: { kind: 'runlog' } }]), 'From the run log');
});

test('the timeline marks each event by its kind, as the agreed design does: filed, an approval, building, done', () => {
  const events = ['Filed', 'Plan approved', 'Logo and site approved', 'Building started', 'Released 0.1.0', '0.1.0 made the default',
    'Report writer merged (PR 218), and reports start on close', 'Closed'];
  assert.deepEqual(events.map(timelineKind), ['filed', 'approval', 'approval', 'building', 'done', 'approval', 'done', 'done']);
  const html = reportPaneHtml({ id: 'P', title: 'P', reached: true }, { state: 'ok', data: { ...full, timeline: events.map((text, i) => ({ at: at(9 - i), text })) } }, 'overview');
  const marks = [...html.matchAll(/<li><i class="tlm ([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(marks, ['filed', 'approval', 'approval', 'building', 'done', 'approval', 'done', 'done']);
});

test('a cancelled outcome shows the short report: why it stopped, what was done and what was left, with no Impact tab', () => {
  const html = reportPaneHtml({ id: 'C', title: 'C', reached: true, head: { cancelled: true } }, { state: 'ok', data: short }, 'impact');
  assert.match(html, /<b>Stopped<\/b>/);
  assert.match(html, /You cancelled it/);
  assert.match(html, /Done before it stopped[\s\S]*The forecast is read\./);
  assert.match(html, /Left[\s\S]*The widget\./);
  assert.doesNotMatch(html, /gtab:impact/);
});

test('no report yet is a plain empty state; a failed read says so and offers Read again', () => {
  const o = { id: 'P', title: 'P', reached: true };
  const none = reportPaneHtml(o, { state: 'none', data: null });
  assert.match(none, /No report yet/);
  assert.doesNotMatch(none, /Could not|error/i);
  assert.match(reportPaneHtml(o, { state: 'error', data: null, error: 'HTTP 500' }), /Could not load the report[\s\S]*data-act="report:again"/);
  assert.match(reportPaneHtml(o, { state: 'loading', data: null }), /Reading the report/);
});

// The engine reads impact values live on every call (GET /api/reports/:outcome), so the page calls it on each open of the pane.
test('opening a finished outcome\'s pane calls the live report route each time, and a refresh while open does not', async () => {
  const tickets = [T('P', null, 'done'), T('P-1', 'P', 'done'), T('Q', null, 'running'), T('Q-1', 'Q', 'ready')];
  const env = makeEnv(engineRoutes({ tickets, extra: { 'GET reports/P': full } }));
  const reads = () => env.sent('GET', /^reports\/P$/).length;
  const settle = () => new Promise(r => setTimeout(r, 0));
  env.setRoute({ view: 'graph', ticket: 'P' }, '#/graph/~/P');
  await load(); await settle();
  assert.equal(reads(), 1, 'the first open reads the report');
  assert.equal(S.reports.P.state, 'ok');
  assert.equal(S.reports.P.data.impact[0].read, full.impact[0].read);
  await load(); await settle();
  assert.equal(reads(), 1, 'a refresh with the pane still open reads nothing again');
  env.setRoute({ view: 'graph', ticket: null }, '#/graph');
  await load();
  env.setRoute({ view: 'graph', ticket: 'P' }, '#/graph/~/P');
  await load(); await settle();
  assert.equal(reads(), 2, 'opening the pane again reads the live values again');
  env.setRoute({ view: 'graph', ticket: 'Q' }, '#/graph/~/Q');
  await load(); await settle();
  assert.equal(env.sent('GET', /^reports\//).length, 2, 'an outcome that is not finished reads no report');
});

test('a finished outcome with no report yet (404) is the empty state, not an error', async () => {
  const env = makeEnv(engineRoutes({ tickets: [T('P', null, 'done'), T('P-1', 'P', 'done')] }));
  env.setRoute({ view: 'graph', ticket: 'P' }, '#/graph/~/P');
  await load(); await new Promise(r => setTimeout(r, 0));
  assert.equal(S.reports.P.state, 'none');
  assert.equal(S.error, null);
});

// The engine writes a line's repositories only sometimes; its pull requests always end with the line's key, made from the
// line's first words. A card with no repositories of its own takes them from the pull requests tagged with its key.
test('each Done-when card names the repositories that met its line, from the line or from its tagged pull requests', () => {
  const r = { ...full, missed: [], lines: [
    { line: 1, text: 'Completed outcomes get reports', state: 'met', evidence: 'e' },
    { line: 2, text: 'Impact reads live', state: 'met', evidence: 'e' },
    { line: 3, text: 'Has a site', state: 'met', evidence: 'e', repos: ['site'] },
    { line: 4, text: 'Nothing merged for this', state: 'met', evidence: 'e' }],
    changed: { pullRequests: [
      { repo: 'o/engine', number: 1, title: 'Write a report [completed-outcomes-get]' },
      { repo: 'o/web', number: 2, title: 'Show the report [completed-outcomes-get]' },
      { repo: 'o/engine', number: 3, title: 'Write it again [completed-outcomes-get]' },
      { repo: 'o/engine', number: 4, title: 'Read live [impact-reads-live]' }] } };
  const cards = reportPaneHtml({ id: 'P', title: 'P', reached: true }, { state: 'ok', data: r }).split('<details class="dw ').slice(1);
  assert.match(cards[0], /Completed outcomes get reports<span class="rp">engine • web<\/span>/);
  assert.match(cards[1], /Impact reads live<span class="rp">engine<\/span>/);
  assert.match(cards[2], /Has a site<span class="rp">site<\/span>/, 'repositories the line names win');
  assert.doesNotMatch(cards[3], /class="rp"/, 'a line no pull request names shows no repositories');
});

test('the Repositories block names each repository by its plain name, linked, with a lock on a private one', () => {
  const r = { ...full, repos: [{ name: 'acme/engine', what: 'Changed', private: true }, { name: 'acme/site', what: 'New repository' }] };
  const side = reportPaneHtml({ id: 'P', title: 'Publish the tool' }, { state: 'ok', data: r }).split('<div class="col side">')[1];
  assert.match(side, /<a href="https:\/\/github.com\/acme\/engine"[^>]*>engine<\/a><span class="lk" title="Private" role="img" aria-label="Private"><svg/);
  assert.match(side, /<a href="https:\/\/github.com\/acme\/site"[^>]*>site<\/a><\/span>/);
  assert.doesNotMatch(side, />acme\//);
  assert.equal(side.match(/class="lk"/g).length, 1);
});
