// No control that looks clickable may do nothing. The first tests are rules over the whole page: every data-act has a
// handler, every <button> has an action, every pointer cursor is accounted for, every ticket cell opens something. The rest lock the dead
// clicks that were found.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { S, invalidate, onDraw, holdDraw, releaseDraw, holdWhilePressed, resetDraw } from '../web/core/store.js';
import { dispatcher, parseAct } from '../web/core/dispatch.js';
import { viewModel } from '../web/core/vm.js';
import { graphSideHtml } from '../web/draw.js';
import { railHtml } from '../web/views/rail.js';
import { sheetHtml, ticketPageHtml } from '../web/views/sheet.js';
import { answerFooterHtml } from '../web/views/question.js';
import { slotCells } from '../web/graph/lanes.js';
import { popSpot, popFit } from '../web/card/hover.js';
import { cardHtml } from '../web/card/view.js';
import { attachInput } from '../web/graph/input.js';
import { attachZoom } from '../web/ui/zoom.js';
import { CELLS } from '../web/model/cells.js';
import { load } from '../web/ctl/load.js';
import { applyRoute } from '../web/ctl/nav.js';
import { makeEnv, keepOutcomesPage, engineRoutes, T, Qe } from './fe-env.mjs';
import { cardModel, ctx as cardCtx, resetCtx } from './helpers/ctx.mjs';

keepOutcomesPage(); // these cover the Outcomes page itself, which only the tour still shows

const web = new URL('../web/', import.meta.url);
const files = readdirSync(web, { recursive: true }).filter(f => !f.startsWith('vendor'));
const read = f => readFileSync(new URL(f, web), 'utf8');
const sources = files.filter(f => f.endsWith('.js')).map(f => [f, read(f)]);
for (const f of files.filter(f => /^ctl\/.*\.js$/.test(f))) await import(new URL(f, web)); // every controller registers its actions

const realSetTimeout = globalThis.setTimeout;
const wait = ms => new Promise(r => realSetTimeout(r, ms));
afterEach(() => wait(25));

// ---- Rules over the whole page ------------------------------------------------------------------------------

test('every data-act the page can draw has a registered handler of the right event type', () => {
  const missing = [];
  const need = (file, name, type) => { if (!dispatcher.has(name, type) && !(type === 'click' && ['change', 'input'].some(t => dispatcher.has(name, t)))) missing.push(`${file}: ${type} ${name}`); };
  for (const [file, src] of sources.filter(([f]) => !f.startsWith('core/'))) {
    // written out: data-act="name:..."; on a form it is a submit action
    for (const m of src.matchAll(/(?<!\[)data-act="([a-z][\w-]*)/g)) {
      const tag = src.slice(src.lastIndexOf('<', m.index), m.index);
      need(file, m[1], tag.startsWith('<form') ? 'submit' : 'click');
    }
    // handed to a helper that writes the button
    for (const m of src.matchAll(/\b(?:sw|toolBtn|addBtn|removeBtn)\(['`]([a-z][\w-]*)/g)) need(file, m[1], 'click');
    for (const m of src.matchAll(/'(set:slots:[-+]1|set:pause)'|\bact: `([a-z][\w-]*):/g)) need(file, parseAct(m[1] ?? m[2]).name, 'click');
  }
  assert.deepEqual(missing, []);
});

test('every button the page can draw has an action: data-act, a form submit, a named hook, or disabled', () => {
  const dead = [];
  const ACTION = /data-act=|data-mm=|data-help-close|data-tab=|data-tour(?:-start)?[= >]|type="submit"|\$\{attrs?\}|\sdisabled[ >]/; // data-tour: ctl/tour.js
  for (const [file, src] of sources) {
    for (const line of src.split('\n')) {
      for (const part of line.split('<button').slice(1)) {
        const tag = part.split('</button')[0];
        const submits = !/type="button"/.test(tag) && src.includes('<form'); // a button with no type submits its form
        const preview = file === 'views/setup.js' && tag.includes('tabindex="-1"'); // the accent preview: drawn inert, tested below
        if (!ACTION.test(tag) && !submits && !preview) dead.push(`${file}: <button${tag.slice(0, 80)}`);
      }
    }
  }
  assert.deepEqual(dead, []);
});

// Every selector that shows a click cursor, with what a click there does. A new pointer cursor fails this until its action is written here.
const CLICKS = {
  '.oc-badge.you': 'data-oc-go (ctl/graph onCardLink)', '.oc-tk': 'data-oc-go link', '.mm-btn': '#mm-btn (ctl/chrome)', '.ug-meter': 'data-act ugopen (ctl/chrome)', '.mm-menu button': 'data-mm', '.btn': 'a link or button', '.chip': 'data-act', '.lnk': 'a link or data-act',
  '.cd': 'a link', '.inbox .it': 'a link or data-act', '.node': 'a link or data-act', 'tr.row': 'data-ticket', '.op': 'data-act', '.x': 'data-act', '.les': 'data-lesson', '.kx': 'data-help-close', '.brief summary': 'details',
  '.rail .grp.fold': 'data-act rail', '.dw > summary': 'details', '.plist .op.many': 'data-act mpick', '.gn': 'canvas pick (graph/input)', '.qnode .qx': 'data-act', '.qadd': 'form submit or data-act', '.idea': 'data-act gidea', '.tbtn': 'data-act or link',
  '.oc-lt .lc-sg': 'data-tab: Work, Proof and Timeline on the step panel (card/hover.js)', '.oc-lt .lc-tks > .lc-tk': 'a link to the ticket (data-oc-go)',
  '.oc-lt .lc-more > summary': 'details', '.lx-editb': 'data-act pedit:open: the proof editor (ctl/proof)', '.lc-chatb': 'data-act pchat:toggle: the proof card\'s chat (ctl/pchat)', '.pc-x': 'data-act pchat:close: the chat\'s cross (ctl/pchat)', '.pc-q': 'data-act pchat:*: the chat\'s quick actions (ctl/pchat)', '.lx-icb': 'data-act pcheck:run: Check now (ctl/proof)',
  '.lx-edits summary': 'details', '.lx-body details > summary': 'details',
  '.gsw': 'data-act', '.gfind-r button': 'data-act gfly', '.wsn': 'details summary, or a link: a work stream name opens the list or that stream (graph.css .wsn::after covers its box)', '.qd summary': 'details', '.qbody .op': 'data-act', '.qsec': 'data-act', '.phead .strip': 'data-act gstrip', '.nw-choice': 'data-act choose', '.nw-row .x': 'data-act', '.nw-add': 'data-act', '.soon-way': 'data-act copyprompt or promptmenu', '.qmic': 'data-act dictate (ctl/dictate.js)',
  '.ltn': 'data-act ltab', 'button.hstate': 'data-act', '.st-sw': 'data-act (the preview one is inert)', '.st-adv summary': 'details', '.tpick > summary': 'details', '.tmenu button': 'data-act', '.st-acc': 'data-act accent', '.st-mdl': 'data-act whisper:pick (views/whisper.js)', '.st-acc-own input': 'colour input', '.tour-b': 'data-tour (ctl/tour.js)', '.tour-x': 'data-tour end (ctl/tour.js)',
  '.us-exact': 'data-act app:exact shows or hides the last share\'s exact data (ctl/setup)',
  '.gwires path.whit': 'a click removes the line (graph/input onUnlink)', '.gfr-x': 'data-act gframe:del: Remove frame (ctl/graph removeFrame)',
  '.gn.ocn > .gnote.add': 'data-act cnote: Add a note under the card (ctl/graph openNote)', '.tsz-b': 'data-act nsize or gframe:size: the text size of a note or a frame name (ctl/graph)',
  '.nt-add': 'data-act snote: Add note opens the work stream note card for typing (views/graph-chrome.js)', '.nt-read': 'data-act snote: a click on the note opens its raw text (ctl/graph)',
  '.wn-go': 'data-act wn:note: Show me opens the note\'s detail (ctl/whatsnew)',
  '.attb': 'data-act attmenu: the + menu of an answer or goal box (ctl/attach)', '.atmi': 'data-act attpick or attgrab: pick files or grab a screen region (ctl/attach)', '.atx': 'data-act attrm: remove a file from the box (ctl/attach)',
  '.vplay': 'data-act voiceplay: play or pause a voice note, in a box or on a ticket (ctl/voice)',
  '.gn.portal .pt-row': 'data-oc-go: the outcome opens in its own stream (ctl/graph onCardLink)',
  '.ep-pb2': 'data-act pedit:preset: a quick start fills the goal (ctl/proof)', '.ep-tb': 'data-act pedit:src: Change source shows or hides the source form (ctl/proof)',
  '.ep-icb': 'data-act pedit:reset or pedit:close or pedit:copy: an icon button of the Edit proof drawer (ctl/proof)', '.ep-chip input': 'a choice of the Edit proof drawer sets its value (ctl/proof)',
  '.ep-chip span': 'the label of a choice of the Edit proof drawer (ctl/proof)', '.ep-btn': 'data-act pedit:save, pedit:close, pedit:keep or pedit:discard (ctl/proof)',
  '.hx-sign': 'data-act opause: remove the sign (views/home.js, ctl/pause)', '.hx-idea': 'a link to the workstream\'s ideas', '.tabs [role=tab]': 'data-act rtab: a question round tab (ctl/answer)', '.hx-panel [role=tab]': 'data-act hxtab: the Timeline and Slots tabs (ctl/home)', '.hx-wstep': 'data-act lslot or dslot: one fewer or one more slot (ctl/lanes, ctl/home)',
  '.hx-tryn': 'data-act ptry:now: the pace figure goes back to the slots on now (ctl/home)',
  '.oc-ghost': 'data-act gsignadd: a hover + puts a stop sign under the outcome (graph/render signGhost, ctl/pause)',
  '.oc-sign': 'data-act opause: the sign comes off (ctl/pause)', '.gcanvas.signing .gn.ocn': 'canvas pick in the Stop sign mode puts the sign there (ctl/pause signPick)',
};
test('every selector with a pointer cursor is a known control', () => {
  const unknown = [];
  for (const f of files.filter(f => f.endsWith('.css'))) {
    for (const [, sel, body] of read(f).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/cursor:\s*pointer/.test(body)) for (const s of sel.split(',').map(s => s.trim())) if (!CLICKS[s]) unknown.push(`${f}: ${s}`);
    }
  }
  assert.deepEqual(unknown, []);
});

// ---- Ticket cells -------------------------------------------------------------------------------------------

const STAGES = [['done', 'd'], ['running', 'p'], ['waiting', 'q'], ['held', 'g'], ['stopped', 'x'], ['ready', 'n']];
const kids = STAGES.map(([stage], i) => T(`P-${i}`, 'P', stage));
const asked = 'P-2';
const tickets = [T('P', null, 'ready', { body: 'Done when\n- a\n' }), ...kids.map(k => ({ ...k, line: 1 }))];
const details = { [asked]: { id: asked, entries: [Qe(1, { text: 'Pick one?' })] } };
const questions = [{ ticket: asked, round: 1, at: 1, text: 'Pick one?', choices: [{ label: 'Yes' }, { label: 'No' }] }];
async function page(hash) {
  await wait(30);
  const env = makeEnv(engineRoutes({ tickets, details, questions }));
  env.loc.hash = hash; applyRoute(); await load();
  return env;
}
// A click on the cell of ticket `id` inside the element that carries data-act="gstrip:P".
const clickCell = (id, cells = false) => {
  const el = { dataset: { act: 'gstrip:P' }, classList: { contains: c => cells && c === 'cells' } };
  const e = { target: { closest: s => (s === '[data-act]' ? el : s === '[data-t]' && id ? { dataset: { t: id } } : null) }, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {} };
  dispatcher.dispatch('click', e); return e;
};

test('every card cell state is a link that names its ticket', async () => {
  await page('#/graph');
  const vm = viewModel();
  cardCtx.asking = new Set([asked]);
  try {
    const html = cardHtml(cardModel(vm.outById.P, vm.outById));
    for (const k of kids) assert.match(html, new RegExp(`<a [^>]*data-tk="${k.id}"`), `${k.stage} ${k.id}`);
    assert.doesNotMatch(html, /<i [^>]*data-tk=/, 'a ticket cell is never inert');
  } finally { resetCtx(); }
});

test('every progress cell, in a pane head and on the rail, names its ticket and opens it', async () => {
  const env = await page('#/graph/~/P');
  const vm = viewModel(), rail = railHtml(vm.outs, 'P', { byOut: vm.outById }), head = graphSideHtml(vm);
  const letters = new Set();
  for (const k of kids) {
    for (const [where, html] of [['rail', rail], ['pane head', head]]) assert.match(html, new RegExp(`<i class="c [${CELLS}][^"]*" data-t="${k.id}"`), `${where} ${k.id}`);
    letters.add(rail.match(new RegExp(`<i class="c (\\w)[^"]*" data-t="${k.id}"`))[1]);
  }
  assert.ok(letters.size >= 5, 'several states are drawn');
  assert.match(rail, /<span class="cells"[^>]*data-act="gstrip:P"/);
  for (const k of kids.filter(k => k.id !== asked)) {
    env.loc.hash = '#/graph/~/P'; applyRoute();
    assert.equal(clickCell(k.id).prevented, true);
    assert.equal(env.loc.hash, `#/graph/~/${k.id}`, `${k.stage} cell opens its ticket`);
  }
});

test('a question cell in a progress strip opens that question, also when the pane already shows Needs you', async () => {
  await page('#/graph/~/P');
  S.gtab = 'needs'; S.gq = null;
  clickCell(asked);
  assert.equal(S.gtab, 'needs'); assert.equal(S.gq, asked);
});

test('a cell on the open outcome opens its ticket on the Outcomes page; beside the cells the rail card stays a link', async () => {
  const env = await page('#/outcomes/P');
  clickCell(asked, true);
  assert.match(env.loc.hash, new RegExp(`^#/outcomes/P/needs/${asked}`));
  env.loc.hash = '#/outcomes/P'; applyRoute();
  clickCell('P-4', true);
  assert.match(env.loc.hash, /^#\/outcomes\/P\/tickets\/P-4/);
  assert.equal(clickCell(null, true).prevented, false, 'not on a cell: the card link goes on');
});

test('slot cells are a picture with no link, since the Runs page they opened is dropped', () => {
  assert.match(slotCells(1, 3), /^<span class="cells lcells" role="img" aria-label="1 of 3 slots in use">/);
  assert.doesNotMatch(slotCells(1, 3), /href=/);
});

// ---- The dead clicks that were found ------------------------------------------------------------------------

test('a press that moves a few pixels is still a click on the card, not a pan', () => {
  const L = {}, box = { classList: { add() {}, remove() {} }, addEventListener: (t, f) => (L[t] ??= []).push(f), setPointerCapture() {} }, picks = [];
  box._g = { cam: { st: { view: { x: 0, y: 0, k: 1 } } }, byId: new Map([['a', { id: 'a' }]]), cb: { onPick: n => picks.push(n?.id) }, light() {}, picked: () => null };
  attachInput(box);
  const card = { dataset: { id: 'a' }, isConnected: true }, target = { closest: s => (s === '.gn' ? card : null) };
  const fire = (t, x) => (L[t] ?? []).forEach(f => f({ button: 0, clientX: x, clientY: 0, target }));
  fire('pointerdown', 0); fire('pointermove', 5); fire('pointerup', 5);
  assert.deepEqual(picks, ['a']);
});

test('no draw happens between a press and its release, so a redraw cannot eat the click', async () => {
  resetDraw();
  const frames = [], drawn = [];
  globalThis.requestAnimationFrame = f => { frames.push(f); return frames.length; };
  const frame = () => frames.splice(0).forEach(f => f());
  onDraw(w => drawn.push(w));
  const L = {}, win = { addEventListener: (t, f) => (L[t] ??= []).push(f) };
  holdWhilePressed(win);
  invalidate(); L.pointerdown[0]({ button: 0 }); frame();
  assert.deepEqual(drawn, [], 'a draw already waiting does not run while the button is down');
  invalidate(); frame();
  assert.deepEqual(drawn, [], 'nor one asked for during the press');
  L.pointerup[0]({}); await wait(5); frame();
  assert.deepEqual(drawn, ['all'], 'it runs after the release');
  holdDraw(); releaseDraw(); invalidate(); frame();
  assert.equal(drawn.length, 2);
  resetDraw();
});

test('a child card with no room beside its card is not opened over it, and its bridge is no wider than the gap', () => {
  assert.equal(popSpot({ left: 100, right: 520 }, 420, 1700), 534);
  assert.equal(popSpot({ left: 20, right: 440 }, 420, 600), null);
  assert.deepEqual(popFit({ left: 100, right: 730 }, 630, 1700), { x: 744, w: null }, 'room at full width');
  assert.deepEqual(popFit({ left: 100, right: 730 }, 630, 1200), { x: 744, w: 420 }, 'a tight window: narrower, still open');
  assert.equal(popFit({ left: 20, right: 650 }, 630, 900).x, null, 'no room at either width');
  const width = +read('card.css').match(/\.oc-pop\.on::before, \.oc-pop\.on::after \{[^}]*width:(\d+)px/)[1];
  const gap = +read('card/hover.js').match(/function popLeft\(card, w, vw, gap = (\d+)/)[1];
  assert.ok(width <= gap, `the bridge (${width}px) must not reach onto the card (gap ${gap}px)`);
});

test('what a hovered card opens is over its neighbours', () => {
  const css = read('graph.css');
  assert.match(css, /\.gcanvas \.gworld \.gn:hover, \.gcanvas \.gworld \.gn:focus-within \{ z-index:var\(--z-bar\) \}/);
  assert.match(css, /\.qnode \{ position:absolute; z-index:var\(--z-over\)/);
  assert.match(read('app.css'), /\na \{[^}]*-webkit-user-drag:none/);
});

test('the ticket page draws its redo form', () => {
  const d = { id: 'X-1', title: 'X', stage: 'done', entries: [] }, t = T('X-1', null, 'done');
  const opts = { id: 'X-1', t, now: 1, ctx: { byId: { 'X-1': t } }, note: {} };
  assert.notEqual(ticketPageHtml(d, { ...opts, redo: { state: 'bad', msg: 'Not sent' } }), ticketPageHtml(d, opts));
  assert.match(read('draw.js'), /ticketPageHtml\([^\n]*redo: S\.redo/);
});

test('a done or cancelled ticket offers no note, since no next run reads it; an open one does', () => {
  for (const stage of ['done', 'cancelled']) assert.doesNotMatch(sheetHtml({ id: 'X-1', title: 'X', stage, entries: [] }, { now: 1, ctx: { byId: {} } }), /data-act="note"/, stage);
  assert.match(sheetHtml({ id: 'X-1', title: 'X', stage: 'ready', entries: [] }, { now: 1, ctx: { byId: {} } }), /data-act="note"/);
});

test('the ticket page breadcrumb links to its parent ticket, and says No outcome only without one', () => {
  const opts = (t) => ({ id: 'X-2', t, now: 1, ctx: { byId: {} }, note: {} });
  const kid = T('X-2', 'X-1', 'cancelled');
  assert.match(ticketPageHtml({ ...kid, entries: [] }, opts(kid)), /<nav class="crumb">[^]*<a href="#\/ticket\/X-1">X-1<\/a>[^]*<\/nav>/);
  assert.match(ticketPageHtml(null, opts(kid)), /<a href="#\/ticket\/X-1">X-1<\/a>/);
  const lone = T('X-2', null, 'ready');
  assert.match(ticketPageHtml({ ...lone, entries: [] }, opts(lone)), /<span>No outcome<\/span>/);
});

test('a cancelled ticket picked on the graph opens a pane that says so', async () => {
  await wait(30);
  const env = makeEnv(engineRoutes({ tickets: [...tickets, T('Z', null, 'stopped', { intent: 'cancelled' })], details: { Z: { id: 'Z', title: 'Z', stage: 'stopped', intent: 'cancelled', entries: [] } }, questions }));
  env.loc.hash = '#/graph/~/Z'; applyRoute(); await load();
  assert.match(graphSideHtml(viewModel()), /aria-label="Ticket Z"/);
});

test('Select all and Select none are off when they would change nothing', () => {
  const a = { t: { id: 'T-1' }, q: { body: { multi: true, choices: [{ label: 'One' }, { label: 'Two' }] } } };
  assert.match(answerFooterHtml(a, { pick: [] }), /data-act="mall:T-1:none" disabled/);
  assert.match(answerFooterHtml(a, { pick: [] }), /data-act="mall:T-1:all">/);
});

test('the accent preview is a picture: it takes no pointer and no focus', () => {
  assert.match(read('views/setup.js'), /class="st-prev" aria-label="Preview" inert/);
  assert.match(read('setup.css'), /\.st-prev \{ pointer-events:none/);
});

test('in the Mac app a link to a stored file opens over the page, since the app opens no second window', () => {
  const L = {}, made = [];
  const doc = { addEventListener: (t, f) => (L[t] ??= []).push(f), querySelector: () => null, body: { append() {} },
    createElement: tag => { const el = { tag, setAttribute() {}, append() {} }; made.push(el); return el; } };
  attachZoom(doc, { inApp: true });
  const link = { textContent: 'report.pdf', querySelector: () => null, getAttribute: () => '/api/blobs/abc' };
  const e = { target: { closest: s => (s.startsWith('a[href') ? link : null) }, prevented: false, preventDefault() { this.prevented = this.defaultPrevented = true; }, stopPropagation() {} };
  L.click[0](e);
  assert.equal(e.prevented, true);
  assert.deepEqual(made.map(m => m.tag), ['div', 'iframe']);
  assert.equal(made[1].src, '/api/blobs/abc');
});
