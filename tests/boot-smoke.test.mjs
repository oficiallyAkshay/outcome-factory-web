// The whole page, booted: web/app.js imported into a DOM test environment over a small fake engine. It proves the modules wire together
// (the split into core, controllers, views and the view model) and that the main views draw from real data without throwing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { counts } from '../web/core/vm.js';
import { snapshotGlobals } from './helpers/globals.mjs';

const NOW = Date.now(), H = 36e5;
const tk = (id, extra = {}) => ({ id, title: `Ticket ${id}`, body: '', stage: 'ready', parent: null, blockers: [], rank: 50, updated: NOW - H, job: 'build', repo: 'web', lane: 'main', ...extra });
const tickets = [
  tk('OF-1', { title: 'Ship the habit tracker', stage: 'running', job: 'outcome', body: 'Done when\n- [x] It opens fast\n- [ ] A widget shows today\n' }),
  tk('OF-2', { parent: 'OF-1', stage: 'done', title: 'Habit list' }),
  tk('OF-3', { parent: 'OF-1', stage: 'running', title: 'Widget', blockers: ['OF-2'] }),
  tk('OF-4', { parent: 'OF-1', stage: 'waiting', title: 'Choose the widget look' }),
  tk('OF-5', { parent: 'OF-1', stage: 'ready', title: 'Sounds', blockers: ['OF-3'] }),
  tk('OF-9', { title: 'Another outcome', stage: 'ready', job: 'outcome', body: 'Done when\n- [ ] One thing\n' }),
  tk('OF-10', { parent: 'OF-9', stage: 'ready', title: 'First step' }),
];
const question = { kind: 'question', round: 1, at: NOW - 6e4, body: { text: 'Which look?', choices: [{ label: 'Light' }, { label: 'Dark' }] } };
const routes = {
  'tickets': tickets,
  'lanes': { key: 'repo', lanes: [{ id: 'main', values: [], slots: 2, used: 1, mode: 'live', catchAll: true }], pools: [], total: 2, cap: 2 },
  'next': [{ id: 'OF-3' }, { id: 'OF-5' }],
  'runs': [{ id: 'r1', ticket: 'OF-3', state: 'running', started: NOW - 3e5, job: 'build' }, { id: 'r0', ticket: 'OF-2', state: 'done', started: NOW - 9e5, ended: NOW - 6e5, job: 'build' }],
  'stats': { slots: { used: 1, total: 2 }, paused: false, machine: 'Test Mac', claim_to_done: { last5: { ms: [1, 2, 3], avg_ms: 6e5 } } },
  'questions': [{ ticket: 'OF-4', round: 1, at: NOW - 6e4, text: 'Which look?', choices: [{ label: 'Light' }, { label: 'Dark' }] }],
  'version': { version: '1.0.0' },
  'config': { paused: false }, 'cells': { local: [{ ticket: 'OF-3', since: NOW - 3e5 }, null], limits: {} }, 'meters': {},
  'roles': [], 'integrations': [], 'metrics': [],
  'tickets/OF-4': { id: 'OF-4', title: 'Choose the widget look', stage: 'waiting', entries: [question] },
};
const fetchFake = async url => {
  const m = String(url).match(/\/api\/([^?]*)/);
  const body = m ? routes[m[1]] : undefined;
  if (body === undefined) return { ok: false, status: 404, json: async () => ({ error: 'no route' }) };
  return { ok: true, status: 200, json: async () => body };
};

test('app.js boots over a fake engine and the views draw: the outcome pane, graph, needs you, setup', async () => {
  const dom = makeDom(readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '').replace(/<link[^>]*>/g, ''));
  const restoreGlobals = snapshotGlobals();
  const restore = dom.install();
  const win = dom.window, loc = win.location;
  Object.assign(loc, { href: 'http://engine.test/', hash: '', search: '', origin: 'http://engine.test', hostname: 'engine.test' });
  const errors = [];
  console.error = (...a) => errors.push(a.join(' ')); console.warn = (...a) => errors.push(a.join(' '));
  // Nothing the page starts may keep the test process alive: its clocks and the poll are unref'd.
  const realST = globalThis.setTimeout, realSI = globalThis.setInterval;
  globalThis.setTimeout = (...a) => { const t = realST(...a); t.unref?.(); return t; };
  globalThis.setInterval = (...a) => { const t = realSI(...a); t.unref?.(); return t; };
  const history = { length: 1, pushState(_s, _t, h) { loc.hash = h; }, replaceState(_s, _t, h) { loc.hash = h; }, back() {} };
  Object.assign(globalThis, { history, fetch: fetchFake, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win) });
  win.addEventListener('error', e => errors.push(String(e.message)));
  const $main = () => dom.document.getElementById('main');
  const settle = async () => { for (let i = 0; i < 12; i++) { await new Promise(r => realST(r, 5)); dom.flushFrames(3); } };
  try {
    await import('../web/app.js');
    await settle();
    assert.match($main().innerHTML, /without you, until[^]*Timeline[^]*Slots by machine/, 'Home draws the figures, the timeline and the factory slots');
    assert.match(dom.document.getElementById('slots').textContent, /Slots 1 of 2/, 'the bar shows the slots');

    for (const [hash, check] of [
      ['#/outcomes/OF-1', html => { assert.equal(loc.hash, '#/graph/~/OF-1', 'an old Outcomes address opens the pane on the graph'); assert.match(html, /class="gside pane/); assert.match(html, /Ship the habit tracker/); assert.match(html, /Needs you/); }],
      ['#/graph', html => { assert.match(html, /graph-canvas/); assert.ok(counts.graph <= counts.builds, 'the graph data is built at most once per view model'); }],
      ['#/needs', html => { assert.match(html, /Which look\?/); assert.match(html, /Choose the widget look|OF-4/); }],
      ['#/setup', html => assert.match(html, /Setup|Settings|Engine|Test Mac/i)],
      ['#/outcomes/OF-1/tickets', html => assert.match(html, /Habit list/)],
    ]) {
      loc.hash = hash; win.dispatchEvent(new win.Event('hashchange'));
      await settle();
      const html = $main().innerHTML;
      assert.ok(html.length > 200, `${hash} drew content`);
      check(html);
    }
    assert.equal(globalThis.fetch, fetchFake, 'a plain page patches no global fetch: no demo, no lessons fixture');
    assert.deepEqual(errors, [], 'no console errors or uncaught errors');
  } finally {
    restore();
    restoreGlobals(); // also when a step above failed or threw
  }
});
