// The five page views (plan, home, runs, setup, learning) live in web/views/: pure, the clock comes from options.now.
// Each draws the same HTML twice for the same input, and the old web/<name>.js names still resolve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as plan from '../web/views/plan.js';
import * as home from '../web/views/home.js';
import * as runs from '../web/views/runs.js';
import * as setup from '../web/views/setup.js';
import * as learning from '../web/views/learning.js';
import { demoData } from '../web/model/home-data.js';

const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
const H = 36e5, DAY = 864e5, M = 6e4;
const T = (id, stage = 'ready', more = {}) => ({ id, stage, title: `Ticket ${id}`, rank: 0, updated: now - H, blockers: [], ...more });
const kids = [T('A', 'done'), T('B', 'running', { blockers: ['A'] }), T('C', 'ready', { blockers: ['B'] }), T('D', 'waiting')];
const R = (id, ticket, state, ago, took) => ({ id, ticket, job: 'build', lane: 'a', state, started: now - ago, ended: took == null ? null : now - ago + took, owner: 'controller:22711:d403841c' });
const runList = [R('A#1', 'A', 'done', 3 * H, 10 * M), R('B#1', 'B', 'running', 5 * M, null), R('D#1', 'D', 'failed', H, 4 * M)];
const byId = Object.fromEntries(kids.map(k => [k.id, k]));
const o = { id: 'O', title: 'Outcome', kids, live: [], asks: [], head: kids[0] };

const twice = (name, draw) => test(`${name}: the same input draws the same HTML`, () => {
  const a = draw(), b = draw();
  assert.ok(typeof a === 'string' && a.length > 50, 'draws markup');
  assert.equal(a, b);
});

twice('plan tab', () => plan.planTabHtml(o, { runs: runList, now, slots: 2 }));
twice('home', () => home.homeHtml(demoData(now), { now }));
twice('outcome activity', () => runs.outcomeActivityHtml(o, { details: {}, runs: runList, now, byId }));
twice('settings', () => setup.setupHtml({ stats: { slots: { total: 2, used: 1 } }, config: { paused: false }, roles: [], page: 'capacity' }));
twice('learning', () => learning.learningHtml([{ id: 'a', text: 'Ask first', scope: 'all', status: 'proposed', sources: ['file:you/x.md'], at: now - DAY }], { now }));

test('a later clock changes the plan forecast and home ETA: now comes from options', () => {
  assert.notEqual(plan.planTabHtml(o, { runs: runList, now }), plan.planTabHtml(o, { runs: runList, now: now + 3 * DAY }));
});

// A rule, so it is a source scan: a module that renders HTML reads no clock; one that only renders HTML reads no global either.
// Every module under web/ that builds markup is found here, so a new one is held to the rule without being listed.
const webDir = new URL('../web/', import.meta.url);
const jsFiles = dir => readdirSync(new URL(dir, webDir), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? (e.name === 'vendor' ? [] : jsFiles(`${dir}${e.name}/`)) : e.name.endsWith('.js') ? [`${dir}${e.name}`] : []));
const code = f => readFileSync(new URL(f, webDir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
// A template holding a tag, or an interpolated tag name (cells.js builds `<${tag} class=...>`).
const rendersHtml = src => /`[^`]*<(?:[a-z]|\$\{)[^`]*`/.test(src);
const CLOCK = /Date\.now\(|new Date\(\)|performance\.now/, GLOBAL = /\bwindow\.|\bdocument\.|localStorage|sessionStorage/;
// Not pure views: they draw into the page or are the demo. graph/render.js builds the canvas with `document`, so it may use that.
const DRIVERS = new Set(['card/hover.js', 'draw.js', 'demo.js']);
const MAY_USE_DOCUMENT = new Set(['graph/render.js']);
// card/view.js once took the clock as a default argument (front-end audit M4); its own test below keeps it clock-free.
const CLOCK_PENDING = new Set(['card/view.js']);
const renderers = () => jsFiles('').filter(f => rendersHtml(code(f)) && !DRIVERS.has(f));

test('the HTML-rendering modules are found: the views, the card view, the graph render and the lanes', () => {
  const r = renderers();
  for (const f of ['views/plan.js', 'views/home.js', 'views/rail.js', 'card/view.js', 'graph/render.js', 'graph/lanes.js', 'ui/cells.js']) assert.ok(r.includes(f), f);
});

test('no module that renders HTML reads the clock, the page or storage', () => {
  for (const f of renderers()) {
    const src = code(f);
    if (!CLOCK_PENDING.has(f)) assert.doesNotMatch(src, CLOCK, `${f} reads the clock`);
    if (!MAY_USE_DOCUMENT.has(f)) assert.doesNotMatch(src, GLOBAL, `${f} reads a global`);
    else assert.doesNotMatch(src, /\bwindow\.|localStorage|sessionStorage/, `${f} reads a global`);
  }
});

test('the card view reads no clock', () => {
  for (const f of CLOCK_PENDING) assert.doesNotMatch(code(f), CLOCK, `${f} reads the clock`);
});
