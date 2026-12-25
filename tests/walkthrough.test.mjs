// Show me in the app, run in the real page: web/app.js booted in the DOM test environment over a fake engine whose notes route
// answers the 0.12 to 0.20 feed. Every note's detail has Show me in the app; every step's control is drawn by the app; and a
// step with `until` (open an outcome, pick Stop sign, open Statuses, or a part that shows) moves on by itself, with no Next.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { NOTES_FEED } from '../web/fixtures/notes/feed.js';

const NOW = Date.now(), H = 36e5;
const tk = (id, extra = {}) => ({ id, title: `Ticket ${id}`, body: '', stage: 'ready', parent: null, blockers: [], rank: 50, updated: NOW - H, job: 'build', repo: 'web', lane: 'main', ...extra });
const tickets = [
  tk('OF-1', { title: 'Ship the habit tracker', stage: 'running', job: 'outcome', body: 'Done when\n- [ ] A widget shows today\n' }),
  tk('OF-2', { parent: 'OF-1', stage: 'running', title: 'Widget' }),
  tk('OF-7', { title: 'A finished outcome', stage: 'done', job: 'outcome', body: 'Done when\n- [x] It opens fast\n' }),
  tk('OF-8', { parent: 'OF-7', stage: 'done', title: 'Fast open' }),
];
// A few extra notes, beside the feed, for the `until` kinds the feed does not hold yet.
const EXTRA = [
  { version: '0.21.0', date: '2026-12-12', title: 'Hold work with a sign', sentence: 'Put a stop sign on an outcome.',
    steps: [{ target: '.tbtn.gsign', text: 'Pick Stop sign.', until: 'click' }, { target: '.oc-card', text: 'Click the outcome to hold.' }] },
  { version: '0.21.0', date: '2026-12-12', title: 'Open an outcome', sentence: 'Open any outcome.',
    steps: [{ target: '.oc-card', text: 'Open an outcome.', until: '.gside' }, { target: '.gside', text: 'Its pane.' }] },
];
const routes = {
  tickets, lanes: [{ id: 'main', name: 'Main', mode: 'on', slots: 2 }], next: [{ id: 'OF-2' }], runs: [],
  stats: { slots: { used: 1, total: 2 }, paused: false, machine: 'Test Mac' }, questions: [], version: { version: '0.21.0' },
  config: { paused: false }, roles: [], integrations: [], metrics: [], statuses: { statuses: [], writes: [] },
  'reports/OF-7': { outcome: 'OF-7', kind: 'short', at: new Date(NOW).toISOString(), why: 'It opens fast.', done: ['Fast open'], left: [] },
  notes: { entries: [...EXTRA, ...NOTES_FEED] },
};
const fetchFake = async url => {
  const m = String(url).match(/\/api\/([^?]*)/), body = m ? routes[decodeURIComponent(m[1])] : undefined;
  if (body === undefined) return { ok: false, status: 404, json: async () => ({ error: 'no route' }) };
  return { ok: true, status: 200, json: async () => body };
};

let dom, win, loc, restore, realST, realSI, wn;
const $ = sel => dom.document.querySelector(sel);
const settle = async (n = 6) => { for (let i = 0; i < n; i++) { await new Promise(r => realST(r, 5)); dom.flushFrames(3); } };
// Wait for the page to reach a state; the walkthrough's own watch runs on a 250 ms clock, so this polls, with a generous cap.
async function until(ok, what) {
  for (let i = 0; i < 400; i++) { if (ok()) return; await settle(1); await new Promise(r => realST(r, 20)); }
  assert.fail(`never reached: ${what}`);
}
const go = async hash => { loc.hash = hash; win.dispatchEvent(new win.Event('hashchange')); await settle(); };
const ringOn = () => { const r = $('#wn-ring'); return !!r && !r.hidden; };
const stepNow = () => wn.S.wn?.tour?.step;
// A click the way a browser makes it: pointer down, pointer up (the graph picks a card here), then click.
function press(el) {
  for (const type of ['pointerdown', 'pointerup']) {
    const e = new win.Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    el.dispatchEvent(e);
  }
  el.click();
}

before(async () => {
  dom = makeDom(readFileSync(new URL('../web/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '').replace(/<link[^>]*>/g, ''));
  restore = dom.install();
  win = dom.window; loc = win.location;
  Object.assign(loc, { href: 'http://engine.test/', hash: '', search: '', origin: 'http://engine.test', hostname: 'engine.test' });
  // The harness lays nothing out; a part in the page and not hidden counts as shown, as a browser would draw it.
  const proto = Object.getPrototypeOf(dom.document.body);
  for (let p = proto; p; p = Object.getPrototypeOf(p)) if (Object.hasOwn(p, 'getClientRects')) {
    p.getClientRects = function () { return this.isConnected && !this.closest('[hidden]') ? [{}] : []; };
    Object.defineProperty(p, 'clientWidth', { get() { return this.isConnected ? 900 : 0; }, configurable: true }); // the graph draws into a canvas with a size
    Object.defineProperty(p, 'clientHeight', { get() { return this.isConnected ? 600 : 0; }, configurable: true });
    break;
  }
  // The Chat tab's React island asks for two things the harness lacks: frames, and a text box whose default can be set.
  win.HTMLIFrameElement ??= class HTMLIFrameElement {};
  const area = Object.getPrototypeOf(dom.document.createElement('textarea'));
  Object.defineProperty(area, 'defaultValue', { get() { return this.textContent; }, set(v) { this.textContent = v; }, configurable: true });
  realST = globalThis.setTimeout; realSI = globalThis.setInterval;
  globalThis.setTimeout = (...a) => { const t = realST(...a); t.unref?.(); return t; };
  globalThis.setInterval = (...a) => { const t = realSI(...a); t.unref?.(); return t; };
  const history = { length: 1, pushState(_s, _t, h) { loc.hash = h; win.dispatchEvent(new win.Event('hashchange')); }, replaceState(_s, _t, h) { loc.hash = h; }, back() {} };
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800, history, fetch: fetchFake, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win) });
  await import('../web/app.js');
  wn = { ...(await import('../web/ctl/whatsnew.js')), ...(await import('../web/core/store.js')) };
  await settle(12);
});
after(() => { wn?.S.wn?.tour && $('[data-act="wn:tourend"]')?.click(); globalThis.setTimeout = realST; globalThis.setInterval = realSI; restore?.(); });

// Open the changelog, the note's detail, and its Show me in the app, each by a click on what the page drew.
async function startTour(title) {
  await go('#/home');
  await wn.openChangelog(); await settle();
  const card = [...dom.document.querySelectorAll('.wn-card')].find(c => c.querySelector('h3')?.textContent === title);
  assert.ok(card, `${title} has a card`);
  card.querySelector('.wn-go').click(); await settle();
  const show = [...dom.document.querySelectorAll('.wn-detail button')].find(b => b.textContent === 'Show me in the app');
  assert.ok(show, `${title}: the detail has Show me in the app`);
  show.click(); await settle();
  assert.equal(stepNow(), 0);
}
const endTour = async () => { $('[data-act="wn:tourend"]')?.click(); await settle(); assert.equal(wn.S.wn?.tour, undefined); };

test('every note\'s detail has Show me in the app', async () => {
  await wn.openChangelog(); await settle();
  const ids = [...dom.document.querySelectorAll('.wn-card .wn-go')].map(b => b.dataset.act);
  assert.equal(ids.length, NOTES_FEED.length + EXTRA.length);
  for (const act of ids) {
    $(`[data-act="${act}"]`).click(); await settle();
    assert.ok([...dom.document.querySelectorAll('.wn-detail button')].some(b => b.textContent === 'Show me in the app'), act);
  }
  wn.closeWhatsNew(); await settle();
});

test('every step target in the feed fixture is a control the app draws', async () => {
  // The pages a step can be on: the graph, an open outcome's pane, a finished outcome's report pane, Settings and its Statuses.
  const pages = ['#/graph', '#/graph/~/OF-1', '#/graph/~/OF-7', '#/setup'];
  const drawn = new Set();
  const targets = [...new Set(NOTES_FEED.flatMap(n => n.steps.map(s => s.target)))];
  for (const hash of pages) {
    await go(hash); await settle(6);
    for (const t of targets) if (dom.document.querySelector(t)) drawn.add(t);
  }
  $('[data-act="setup:statuses"]')?.click(); await settle(6);
  for (const t of targets) if (dom.document.querySelector(t)) drawn.add(t);
  assert.deepEqual(targets.filter(t => !drawn.has(t)), [], 'each target marks a control the app draws');
});

// Every note's walkthrough runs to its end in the real page. A step with `until` (open an outcome, pick Stop sign, open Statuses,
// or a part that shows) moves on by itself when the user does it, with no Next; a step without one moves on with Next.
const KIND = {
  'See what a finished outcome did': 'open an outcome',
  'Ask about any outcome': 'open an outcome, then its Chat tab',
  'Your tracker, your statuses': 'open Statuses',
  'Hold work with a sign': 'pick Stop sign',
  'Open an outcome': 'a part that shows',
};
for (const { title, steps } of [...NOTES_FEED, ...EXTRA]) test(`${KIND[title] ?? 'Next only'}: the walkthrough of "${title}" goes to the page, marks each control and moves on`, async () => {
  await startTour(title);
  try {
    for (const [i, s] of steps.entries()) {
      const last = i === steps.length - 1;
      await until(() => stepNow() === i && ringOn() && $('#wn-coach')?.textContent.includes(s.text), `step ${i + 1} marks ${s.target}`);
      assert.match($('#wn-coach').textContent, last ? /Close/ : /Skip[^]*Next/, 'the card has Skip and Next, the last one Close');
      if (s.until) {
        // A done outcome for the report; the outcome still running for the Chat tab.
        const pick = s.target === '.oc-card' || s.target === '.oc.done .oc-card' ?`.gn[data-id$="${title.startsWith('See what') ? 'OF-7' : 'OF-1'}"] .oc-card` : s.target;
        // The click a browser makes on the control (the graph picks a card on pointer up); for a part that shows, the app opens it.
        if (s.until === 'click') press($(pick));
        else await go('#/graph/~/OF-1');
      } else $(`[data-act="${last ? 'wn:tourend' : 'wn:tournext'}"]`).click();
      // The last step's action ends the walkthrough: the user is never left on a step after doing it.
      await until(() => (last ? !wn.S.wn?.tour : stepNow() === i + 1), `step ${i + 1} moves on${s.until ? ' by itself' : ''}`);
    }
  } finally { await endTour(); }
});
