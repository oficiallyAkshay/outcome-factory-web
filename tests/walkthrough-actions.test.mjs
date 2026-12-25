// The actions a What's new walkthrough step may wait for (web/core/did.js): for each, a step whose `until` is the action's part
// ([data-did~="<name>"]) stays while the user has not done it (another action does not count), and moves on by itself once the
// user does it, through the code the app runs for it. The walkthrough is web/ctl/whatsnew.js; its watch ticks every 250 ms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
// The harness lays nothing out; a part in the page counts as shown, as a browser would draw it.
for (let p = Object.getPrototypeOf(dom.document.documentElement); p; p = Object.getPrototypeOf(p)) if (Object.hasOwn(p, 'getClientRects')) {
  p.getClientRects = function () { return this.isConnected && !this.closest('[hidden]') ? [{}] : []; };
  break;
}
globalThis.addEventListener ??= dom.window.addEventListener.bind(dom.window);
Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800 }); // the hover tip sits inside the window
const { makeEnv } = await import('./fe-env.mjs');
const { S } = await import('../web/core/store.js');
const { dispatcher } = await import('../web/core/dispatch.js');
const { ACTIONS, shows, did } = await import('../web/core/did.js');
const { changelog, planNotes } = await import('../web/model/whatsnew.js');
await import('../web/ctl/whatsnew.js');
const { ensureLayout } = await import('../web/ctl/layout.js');
const { keepNote, sizeNote, sizeFrame, arrangeMove, undoGraph } = await import('../web/ctl/graph.js');
const { attachInput } = await import('../web/graph/input.js');
const { attachCards } = await import('../web/card/hover.js');
const { installWindow } = await import('../web/ctl/native.js');
await import('../web/ctl/setup.js');
dispatcher.install(dom.document);

const WS = 'w1', SCOPE = `all:${WS}:open`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const settle = async () => { for (let i = 0; i < 10; i++) await wait(0); };
const stepNow = () => S.wn?.tour?.step;
const act = name => { const b = dom.document.createElement('button'); b.dataset.act = name; dom.document.body.append(b); b.click(); b.remove(); };

// A work stream's layout in the engine, with one card P, its note and one frame round it.
function engine() {
  const db = { cards: { P: { x: 0, y: 0, w: 300, h: 80 } }, frames: { F: { title: 'Launch', x: -16, y: -40, w: 332, h: 136, members: ['P'] } }, notes: { P: { text: 'Keys first', w: 300, h: 32 } } };
  const routes = new Proxy({}, { get(_, key) {
    const m = /^(GET|PUT|DELETE) streams\/w1\/layout(?:\/(cards|frames|notes)\/([^/?]+))?$/.exec(key);
    if (!m) return undefined;
    const [, method, kind, item] = m;
    if (!kind) return method === 'GET' ? () => ({ stream: WS, ...structuredClone(db) }) : undefined;
    return body => { if (method === 'PUT') db[kind][decodeURIComponent(item)] = body; else delete db[kind][decodeURIComponent(item)]; return { stream: WS, ...structuredClone(db) }; };
  } });
  return routes;
}
async function graphPage() {
  makeEnv(engine());
  S.r = { view: 'graph', id: null, ws: WS, tab: null, ticket: null, filter: 'open' };
  S.gfilter = 'open';
  await ensureLayout(WS); await settle();
}

// Start a walkthrough of one step that waits for `name`, then a last step; return how to end it.
function startTour(name) {
  const plan = changelog([{ version: '0.40.0', date: '2026-12-18', title: `Try ${name}`, sentence: 'Try it.',
    steps: [{ target: ACTIONS[name].control, text: 'Do it.', until: shows(name) }, { target: 'body', text: 'Done.' }] }]);
  S.wn = { plan, open: false, tab: 0 };
  act(`wn:tour:${planNotes(plan)[0].id}`);
  assert.equal(stepNow(), 0, 'the walkthrough is on the step');
}
// The step stays while the action is not done, also when another action is, and moves on once `doIt` does it.
async function walk(name, doIt) {
  startTour(name);
  try {
    did(name === 'undo' ? 'select' : 'undo'); // another action
    await wait(400);
    assert.equal(stepNow(), 0, `${name}: the step stays while the user has not done it`);
    await doIt();
    await wait(400);
    assert.equal(stepNow(), 1, `${name}: the step moves on by itself once the user does it`);
  } finally { act('wn:tourend'); await settle(); }
  assert.equal(dom.document.documentElement.dataset.did, undefined, 'the mark goes with the walkthrough');
}

test('every action names a control and a part that shows, for the engine\'s app-actions.json', () => {
  assert.deepEqual(Object.keys(ACTIONS).sort(), ['card-move', 'fault-sent', 'line-card', 'note-save', 'select', 'text-size', 'undo', 'update-check', 'wait-why']);
  for (const [name, a] of Object.entries(ACTIONS)) { assert.ok(a.control && a.about, name); assert.equal(shows(name), `[data-did~="${name}"]`); }
  assert.throws(() => did('dance'), /Unknown action/);
});

test('an action done before its step does not move the step on', async () => {
  await graphPage();
  startTour('undo'); // a walkthrough already showing, on an earlier note
  try {
    S.cnote = 'o:P';
    keepNote({ dataset: { note: 'o:P' }, value: 'Saved before', closest: () => ({ offsetWidth: 300, offsetHeight: 32 }) });
    startTour('note-save');
    await wait(400);
    assert.equal(stepNow(), 0, 'the earlier save does not count');
  } finally { act('wn:tourend'); await settle(); }
});

test('pick a text size: a note\'s size, and a frame name\'s size, move the step on', async () => {
  await graphPage();
  await walk('text-size', () => sizeNote('o:P', 'L'));
  await walk('text-size', () => sizeFrame('F', 'XL'));
});

test('undo: Cmd+Z on a work stream graph moves the step on', async () => {
  await graphPage();
  S.cnote = 'o:P';
  keepNote({ dataset: { note: 'o:P' }, value: 'Changed', closest: () => ({ offsetWidth: 300, offsetHeight: 32 }) });
  await walk('undo', () => assert.equal(undoGraph(), true));
});

test('move a card by drag moves the step on', async () => {
  await graphPage();
  S.garr = { scope: SCOPE, on: true, undo: [] };
  await walk('card-move', () => arrangeMove('o:P', [400, 0], { w: 300, h: 80 }));
  S.garr = { scope: null, on: false, undo: [] };
});

test('save a card note moves the step on', async () => {
  await graphPage();
  await walk('note-save', () => {
    S.cnote = 'o:P';
    keepNote({ dataset: { note: 'o:P' }, value: 'Wait for the keys', closest: () => ({ offsetWidth: 300, offsetHeight: 32 }) });
  });
});

test('a Cmd+drag box that selects cards moves the step on', async () => {
  // A canvas with only what the graph's input uses: one card A at 0,0.
  const L = {}, cls = () => { const s = new Set(); return { add: (...k) => k.forEach(x => s.add(x)), remove: (...k) => k.forEach(x => s.delete(x)), toggle: (k, v) => ((v ?? !s.has(k)) ? s.add(k) : s.delete(k)), contains: k => s.has(k) }; };
  const box = { style: {}, classList: cls(), dataset: {}, addEventListener: (t, f) => (L[t] ??= []).push(f), removeEventListener: (t, f) => { L[t] = L[t].filter(x => x !== f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => true };
  const world = { style: { setProperty() {} }, append() {}, closest: () => null };
  const card = { dataset: { id: 'A' }, style: {}, classList: cls(), closest: () => null, querySelector: () => null };
  const cam = { st: { view: { x: 0, y: 0, k: 1 } }, box, world, vw: { style: {} }, pinH: [], bb: { x0: 0, y0: 0 }, W: 1000, H: 800 };
  box._g = { cam, pos: new Map([['A', { x: 0, y: 0 }]]), size: new Map([['A', { w: 300, h: 74 }]]), byId: new Map([['A', { id: 'A', kind: 'outcome' }]]), els: new Map([['A', card]]), world, svg: { append() {} }, arr: { on: false }, cb: { onGroup() {}, onPick() {} }, rewire() {}, light() {}, picked: () => null };
  attachInput(box);
  const fire = (t, e) => { // stopPropagation stops the later listeners, as in the browser
    let stop = false;
    const ev = { button: 0, pointerId: 1, target: world, metaKey: true, ctrlKey: false, shiftKey: false, preventDefault() {}, stopPropagation: () => { stop = true; }, ...e };
    for (const f of [...(L[t] ?? [])]) { if (stop) break; f(ev); }
  };
  await walk('select', () => {
    fire('pointerdown', { clientX: -20, clientY: -20 });
    fire('pointermove', { clientX: 40, clientY: 40 });
    fire('pointerup', { clientX: 40, clientY: 40 });
    assert.deepEqual([...box._sel], ['A'], 'the box selected the card');
  });
});

test('hover a muted Done when line so what it waits on shows moves the step on', async () => {
  attachCards(() => ({ get: () => undefined }));
  dom.document.body.insertAdjacentHTML('beforeend', '<div class="oc"><div class="oc-card"><div class="oc-row" data-why tabindex="0"><span class="lb">Met line</span><span class="oc-tip">Needs</span></div><div class="oc-row wait" data-why tabindex="0"><span class="lb">Waits</span><span class="oc-tip">Not started</span></div></div></div>');
  const [plain, muted] = dom.document.querySelectorAll('.oc-row');
  for (const row of [plain, muted]) row.querySelector = sel => (sel === ':scope > .oc-tip' ? row.lastElementChild : null); // the harness has no :scope
  const over = el => el.dispatchEvent(new dom.window.MouseEvent('mouseover', { bubbles: true }));
  await walk('wait-why', async () => {
    over(plain); await wait(400);
    assert.equal(stepNow(), 0, 'a line that waits on nothing does not count');
    over(muted);
    assert.ok(dom.document.querySelector('.oc-tk-tip'), 'what it waits on shows');
  });
  dom.document.querySelector('.oc')?.remove(); dom.document.querySelector('.oc-tk-tip')?.remove();
});

test('Check now for an update moves the step on, in the Mac app', async () => {
  makeEnv({});
  const posted = [];
  globalThis.webkit = { messageHandlers: { of: { postMessage: m => posted.push(m) } } };
  try {
    await walk('update-check', () => act('app:op:checkUpdates'));
    assert.deepEqual(posted.filter(m => m.type === 'app:op'), [{ type: 'app:op', op: 'checkUpdates' }], 'the app was asked to look');
  } finally { delete globalThis.webkit; }
});

test('Send report on the Mac app\'s fault report ask moves the step on', async () => {
  makeEnv({});
  installWindow();
  await walk('fault-sent', () => globalThis.of.faultSent());
});
