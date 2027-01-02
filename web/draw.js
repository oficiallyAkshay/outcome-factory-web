// The page, drawn: the view model and the ui state in, HTML out, written through mount.js. The drawer the store calls once per frame.
// Rules: a draw never navigates (the router settles redirects first), never reads the route from the address, and writes only
// when the HTML changed. It reads the view model (core/vm.js, built once per draw) and the ui state, never the raw engine data.
import { openQuestion } from './model/questions.js';
import { metersHtml } from './views/meters.js';
import { meters, metersReading, machineNames } from './model/meters.js';
import { slotsText, heatNote } from './model/tickets.js';
import { streamSlots } from './model/lanes.js';
import { settingsBarHtml, tabsHtml, missingHtml, liveHtml, machineMenuHtml, pausedHtml, loadingHtml, paneLoadingHtml, tooOldHtml, noOutcomesHtml } from './views/status.js';
import { helpHtml } from './views/help.js';
import { meterHtml, popHtml } from './views/urgent.js';
import { whatsNewHtml } from './views/whatsnew.js';
import { updateHtml } from './views/update.js';
import { newestVersion } from './model/update.js';
import { ticketPageHtml, ticketModalHtml, sheetHtml } from './views/sheet.js';
import { paneHtml, paneOn } from './views/pane.js';
import { needsHtml, askNodeHtml } from './views/question.js';
import { initCard } from './model/page-card.js';
const notNowOf = vm => notNowHtml(notNowList(S.preview, vm.detail, { on: settings()['cards.commands'] === true }));
const pcardOf = id => ({ st: S.pcard[id] ?? initCard(), else: !!S.pcardElse[id], split: S.split });
import { graphHtml, graphLoadingHtml } from './views/graph-chrome.js';
import { rowOf } from './model/lanes.js';
import { learningHtml } from './views/learning.js';
import { railHtml } from './views/rail.js';
import { headHtml, ticketsHtml, overviewHtml, closeTools, chatHtml } from './views/outcome.js';
import { soonHtml } from './views/new.js';
import { reportPaneHtml } from './views/report.js';
import { finished } from './model/report.js';
import { esc } from './ui/html.js';
import { send, TYPES, inApp, canGrab, canDictate, canVoice } from './core/bridge.js';
import { attachKey } from './views/attach.js';
import { call } from './core/dispatch.js';
import { S } from './core/store.js';
import { base } from './core/api.js';
import { drawn } from './core/times.js';
import { $, setHtml, setCls, setText, keepUi, restoreUi, fillTimes } from './core/mount.js';
import { drawCharts } from './chart.js';
import { mountChats } from './chat.js';
import { store as chatStore } from './chatpanel.js';
// The question's chat, as the views read it: whether the one chat panel is open for a question, and whether it holds messages.
export const chatOf = id => ({ open: S.qchat?.id === id, has: (chatStore.get('question', id).messages?.length ?? 0) > 0 });
import { syncTracesSoon } from './ui/cells.js';
import { drawGraph } from './graph/render.js';
import { planTabHtml } from './views/plan.js';
import { homeData } from './model/home.js';
import { selfFiled } from './model/self-filed.js';
import { expectedExtra, fromEngine, withExtra } from './model/expected-extra.js';
import { HOURS, homePlan } from './model/home-plan.js';
import { unitsAhead, UNITS_PER_HOUR } from './model/usage-plan.js';
import { demoData, liveData, throughputData, isWhatIf, whenOf } from './model/home-data.js';
import { homeHtml, homeLoadingHtml } from './views/home.js';
import { outcomeActivityHtml } from './views/runs.js';
import { setupHtml } from './views/setup.js';
import { makeHash } from './model/route.js';
import { fullPageError } from './model/status.js';
import { ownedIds } from './model/tree.js';
import { streamOf } from './model/stream-layout.js';
import { askState, pickOf, gscope, nameShown, savedName, savedAccent, runOf, hasLayout, savedLayout } from './core/model.js';
import { viewModel } from './core/vm.js';
import { flipCheck } from './card/steps.js';
import { refreshCells } from './slot-cells.js';
import { wakeScribble } from './card/scribble.js';
import { wakeTicks } from './card/hover.js';
import { settings } from './model/owner-settings.js';
import { drawWires } from './card/wires.js';
import { notNowHtml } from './views/not-now.js';
import { notNowList } from './model/not-now.js';

const native = inApp();
// What the open documents look like, so an open question box is drawn again when one opens, loads or is saved.
const docsKey = docs => Object.entries(docs).map(([h, d]) => `${h}${d.open ? 'o' : ''}${d.text == null ? '' : 't'}${d.error ?? ''}${d.said ?? ''}`).join();
export const draw = (what = 'all') => (what === 'meters' ? drawMeters() : what === 'bar' ? drawBar() : drawPage());

// The Mac app drags the window from the bar, except over its controls; it needs their boxes and the bar's height.
// It is told only when they changed: a draw that moves nothing sends nothing.
let barSig = '';
export function reportBar() {
  if (!native) return;
  const bar = $('bar');
  const rects = [...bar.querySelectorAll('a, button')].map(el => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); });
  const height = Math.round(bar.getBoundingClientRect().height), sig = JSON.stringify([height, rects]);
  if (sig === barSig) return;
  barSig = sig; send(TYPES.bar, { height, rects });
}

// The marks the page puts on elements it does not draw as markup: the Find ring on the card, line or cell Find went to (S.findMark).
// They follow the state on every draw (and after the graph draws its cards), so a redraw never drops them and no timer puts them back.
export function drawMarks(doc = globalThis.document) {
  const key = S.findMark;
  const q = key == null ? null : globalThis.CSS?.escape?.(key) ?? String(key).replace(/["\\]/g, '\\$&');
  const want = new Set(q == null ? [] : doc.querySelectorAll(`[data-tk="${q}"], [data-ticket="${q}"], .oc-kid[data-kid-id="${q}"], .gn[data-id="${q}"], .gn[data-id="o:${q}"]`));
  for (const e of doc.querySelectorAll('.find-hit')) if (!want.has(e)) e.classList.remove('find-hit');
  for (const e of want) e.classList.add('find-hit');
}

// The graph's meters strip, when the page has one (the Graph view with the Meters switch on).
function drawMeters(vm = viewModel()) {
  const box = $('meters');
  if (!box) return;
  const list = S.live === 'offline' ? [] : S.meters ? meters(S.meters, { hist: S.meterHist, slots: vm.slots, guard: vm.stats?.guard }) : metersReading(!!S.meterRemote);
  const names = machineNames(S.meters ?? (S.meterRemote ? { remote: { name: S.meterRemote } } : null));
  box.classList.toggle('two', !!names);
  setHtml(box, metersHtml(list, names)); fillTimes(box); // a held time moves on with each read, though the markup is the same
}

export function drawBar() {
  const vm = viewModel();
  const n = nameShown();
  setText(document.querySelector('.tb-title'), n); if (document.title !== n) document.title = n;
  const inSettings = S.r.view === 'setup';
  setHtml($('tabs'), inSettings ? settingsBarHtml(makeHash({ view: 'outcomes', id: S.lastOut })) : tabsHtml(S.r.view, vm.needsN, S.tabRoutes, S.needsFrom));
  setHtml($('miss'), missingHtml(S.missing));
  { const sm = vm.slots; const sl = $('slots'), u = vm.urgent; sl.hidden = !u && (!sm || !sm.total);
    // With an urgent fix running the bar's slot figure is the meter (views/urgent.js), on every view; with none it is the plain figure.
    if (u) { setHtml(sl, meterHtml(u, S.ug)); sl.removeAttribute('title'); } else if (sm?.total) { setText(sl, slotsText(sm)); sl.title = heatNote(sm) || 'Slots in use now, of all slots'; }
    if (S.r.view === 'home' && !u) sl.hidden = true; // Home says the slots itself
    const ug = $('ug'); if (ug) setHtml(ug, u && S.ug ? popHtml(u) : ''); if (ug && u && S.ug) fillTimes(ug); }
  drawMeters(vm);
  refreshCells(); // the header's cells: a busy cell's mark is its ticket's card cell, so it follows the board
  document.body.classList.toggle('no-nums', !S.nums); // the order-numbers switch (S.nums) as the page class the card styles read
  setHtml($('live'), liveHtml(S.live, S.lastOk || null, S.error, S.runsOld, S.cut));
  $('live').className = `pill ${(S.runsOld || S.cut) && S.live !== 'offline' ? 'warn' : { live: '', polling: 'warn', offline: 'bad', loading: 'neutral' }[S.live]}`;
  $('live').hidden = S.live !== 'offline' && !S.runsOld && !S.cut; // the bar names the read state only when Outcome Factory is paused
  document.querySelector('.vbar').hidden = fullPageError(S.live, vm.loaded) || S.r.view === 'new'; // New outcome is a focus mode: the view tabs step aside until it closes
  const name = vm.stats?.machine || (native ? 'This Mac' : location.hostname || 'This Mac');
  setHtml($('mm'), machineMenuHtml({ name, open: S.mm, app: !!native, version: newestVersion(S.app?.version, S.engine?.version) }));
  $('help').hidden = !S.help; // the keys dialog
  if (S.help) setHtml($('help-body'), helpHtml({ app: !!native }));
  const wn = $('wn'); // What's new after an update: the corner card or its page (a shell without the box draws none)
  if (wn) setHtml(wn, whatsNewHtml(S.wn));
  const upd = $('upd'); // the update window, over everything; docked beside What's new while it shows (a shell without the box draws none)
  if (upd) setHtml(upd, S.upd && !S.upd.hidden ? updateHtml(S.upd, S.updNotes?.lines, { docked: !!S.wn }) : '');
  reportBar();
}

let railDone = 0; // the rail-follow request this draw already scrolled for
// Move cards on the graph of `scope`: { on, has } from the state and the saved layout, and that layout's stored spots and frames.
// Several selected cards dropped together (graph/input.js): kept at once, in or out of the Move cards mode.
const groupTo = scope => (moves, sizes) => call('graph:group', scope, moves, sizes);
// Notes go under the outcome cards of a work stream's graph only (its layout is kept in the engine): `noted`, and `note` the card typed in.
// framing: a work stream's graph, where frames are made.
export const arrangeOf = scope => { const { ws, saved, frames, notes, noteSizes } = savedLayout(scope); return { scope, on: !!S.garr.on && S.garr.scope === scope, has: hasLayout(scope), saved, frames, notes, noteSizes, noted: !!ws, note: ws ? S.cnote : null, framing: !!ws || !!streamOf(scope) || !S.laneCfg?.lanes?.length }; }; // the layout comes later than the address: the bar keeps the Frame button the drawn page has

// Home: the loading skeleton until the board and the machines are read. ?demo draws sample data; ?slots=18 and ?block=a:b play the queue
// on other counts and other waits and change no setting.
// The expected work, played through the queue once for each change of what it stands on (a play of a big board takes about 70 ms).
let soonMemo = { key: [] };
// Every slot a run can take: the machines' total and, while it is open, Railway's (the engine's `total` leaves Railway out).
const slotsInAll = vm => (vm.laneCfg?.total == null ? Infinity : vm.laneCfg.total + (S.stats?.slots?.burst?.total ?? 0));
function withExpectedWork(d, vm, H) {
  const hours = H.tp?.rates?.hours ?? HOURS, lanes = vm.laneCfg?.lanes ?? [], key = [S.tickets, S.asking, H.finished, H.tp, JSON.stringify([slotsInAll(vm), lanes.map(l => [l.id, l.slots, l.mode])])];
  if (key.some((k, i) => k !== soonMemo.key[i])) {
    const x = H.tp?.expected !== undefined ? fromEngine(H.tp.expected) : expectedExtra(S.tickets, H.finished, vm.now, { ticketHours: hours.build });
    const plan = H.tp ? homePlan(S.tickets, { asking: S.asking ?? new Set(), lanes: lanes.map(l => ({ id: l.id, slots: l.slots, off: l.mode ? l.mode === 'off' : l.slots === 0 })), total: slotsInAll(vm), hours, each: x ? x.perLine * hours.build : 0, /* the rate comes a moment after the page; the slots count from the first draw */ now: vm.now }) : null;
    soonMemo = { key, x, plan };
  }
  const { x, plan } = soonMemo, ahead = plan && d?.unitsPlan ? unitsAhead(H.meters?.units, plan.spans, vm.now, d.unitsPlan.hours ?? 168, H.tp?.rates?.unitsPerHour ?? UNITS_PER_HOUR) : null;
  return withExtra(d, x, plan, ahead && { ...ahead, unused: undefined, by: undefined }); // what goes unused is not shown: the engine sends no such figure
}
function homePage(vm) {
  const q = new URLSearchParams(globalThis.location?.search ?? ''), demo = q.has('demo'), H = S.home;
  if (!demo) H.kick?.();
  const tally = vm.laneCfg && vm.outs ? homeData(vm.outs, { laneCfg: vm.laneCfg }).streams : [];
  const input = { tickets: S.tickets, asking: S.asking, laneCfg: vm.laneCfg, cells: H.cells, meters: H.meters, now: vm.now, paused: !!vm.config?.paused, tally, first: (H.first ??= {}) };
  // The figures come from the engine's one read; the page plays its own plan only for the what-ifs, and for an engine that has no such read.
  let d = demo ? (q.has('slow') && !vm.outs ? null : demoData()) : isWhatIf(q) || H.tp === null ? liveData({ ...input, slots: q.get('slots'), block: q.get('block'), pace: H.tp?.factory?.pace }) : throughputData({ ...input, tp: H.tp });
  if (d && !demo && (H.tp?.selfFiled || H.runs)) { d.self = H.tp?.selfFiled ?? selfFiled(S.tickets, H.runs, vm.now); d = withExpectedWork(d, vm, H); }
  return d ? homeHtml(d, { now: vm.now, tab: H.tab, pending: S.pending, msg: S.hmsg, moving: S.hdrag?.id ?? null, busy: H.busy, slotErr: H.slotErr, urgent: vm.urgent, reading: !!H.reading || S.vread === 'home' || (demo && q.has('reading')), when: demo || isWhatIf(q) ? null : whenOf(H.tp), live: S.live, tryN: H.try, width: globalThis.innerWidth }) : homeLoadingHtml();
}

function drawPage() {
  const vm = viewModel();
  document.documentElement.dataset.view = S.r.view; // the screen an alert shows on: the Mac app's fault report names it (a fixed word, never a title)
  drawBar();
  const main = $('main'), outs = vm.outs;
  if (fullPageError(S.live, vm.loaded)) { setCls(main, 'full'); setHtml(main, pausedHtml({ error: S.error })); drawn({ view: S.r.view, failed: true }); return; }
  if (S.r.view === 'new') return drawNew();
  const kept = keepUi(main);
  const focus = kept.focus;
  setCls(main, S.r.view === 'outcomes' ? 'main' : 'full');
  let html = null; // what the view says, written once below, only when it differs from the last write
  if (S.r.view === 'outcomes') html = outcomesHtml(vm);
  else if (S.r.view === 'ticket') html = vm.loaded ? ticketPageHtml(vm.detail[S.r.ticket], { id: S.r.ticket, t: vm.byId[S.r.ticket], now: vm.now, ctx: vm.sheetCtx, note: S.note, why: vm.why[S.r.ticket], redo: S.redo ?? {}, ci: vm.ci?.[S.r.ticket] ?? null, api: base(), docs: S.docs, play: S.play, preview: S.preview, render: paneOn(globalThis.location?.search) ? paneHtml : sheetHtml }) : loadingHtml();
  else if (S.r.view === 'needs') html = !vm.loaded ? loadingHtml() : needsHtml(vm.asks, { sel: S.r.ticket, detail: vm.detail, pick: pickOf(S.r.ticket), draft: S.draft[S.r.ticket] ?? '', note: !!S.noteOpen[S.r.ticket], sent: S.sent?.id === S.r.ticket ? S.sent : null, answered: vm.answered, api: base(), now: vm.now, copied: S.copied, browse: vm.openIds, docs: S.docs, tabs: S.roundTab, attach: attachView(), mic: micFor('p-ans'), preview: S.preview, fcard: S.fcard, pcard: pcardOf(S.r.ticket), notNow: notNowOf(vm), chat: chatOf });
  else if (S.r.view === 'home') html = homePage(vm);
  else if (S.r.view === 'graph') html = outs ? graphHtml(vm.graph, graphOpts(vm)) + graphSideHtml(vm) : graphLoadingHtml();
  else if (S.r.view === 'learning') html = S.missing.has('lessons') ? tooOldHtml('lessons', S.engine) : learningHtml(vm.lessons, { sel: S.lesson, now: vm.now, tab: S.ltab, scope: S.lscope, edit: S.ledit, msg: S.lmsg, busy: S.lbusy, run: runOf, reading: !!S.lbusy || S.vread === 'learning' || (q => q.has('demo') && q.has('reading'))(new URLSearchParams(globalThis.location?.search ?? '')) });
  else if (S.r.view === 'setup') html = setupHtml({ page: S.setup, stats: vm.stats, config: vm.config, cells: S.cells, cellsWant: S.cellsWant, roles: vm.roles, integrations: vm.integrations, name: savedName(), accent: savedAccent(), pending: S.pending, msg: S.smsg, app: S.app ?? null, shareOpen: !!S.shareOpen, now: vm.now, laneCfg: vm.laneCfg, lanesRead: !!S.tickets, ldraft: S.ldraft, statuses: S.statuses, sdraft: S.sdraft, whisperSetup: S.whisperSetup, push: S.push });
  const modal = S.tmodal && S.r.ticket; // the wide ticket view is part of the one string, so a skipped write never doubles or strands it
  const changed = html != null && setHtml(main, html + (modal ? ticketModalHtml(sheetFor(S.r.ticket, true, vm)) : ''));
  // The graph canvas is the page's own island (data-own): the patch keeps it, its cards and its classes, so nothing is swapped back here.
  if (changed) restoreUi(main, { scroll: kept.scroll, focus: undefined });
  drawMeters(vm); // a strip this draw just put there
  if (S.railFollow !== railDone) { railDone = S.railFollow; if (globalThis.matchMedia?.('(max-width: 900px)').matches) globalThis.scrollTo?.(0, 0); else main.querySelector('.rail .cd[aria-current]')?.scrollIntoView({ block: 'nearest' }); } // once per route change that asked for it (the draw remembers it, the state is not touched)
  if (changed && focus) restoreUi(main, { scroll: [], focus, sel: kept.sel });
  flipCheck(main); wakeScribble(); drawWires(main); // the card's step rotation, review canvas and wait wires follow what this draw wrote
  drawMarks(); syncTracesSoon(); wakeTicks();
  // An edit on the graph (S.gnow, ctl/graph.js) draws the graph in this draw, so the frame after the drop or the line already shows
  // the new layout: never the guessed one first, then a jump. Every other draw draws it in the next frame.
  const now = S.gnow; S.gnow = false;
  const graphView = () => {
    if (S.r.view === 'graph' && outs) {
      drawGraph(main, vm.graph, { scope: gscope(), sel: S.r.ticket, onPick: n => call('graph:pick', n) /* a pick replaces, so Back leaves the graph instead of walking every click */, onOpen: n => call('graph:open', n), overlay: graphOverlay(vm), onLink: l => call('graph:link', l), ...graphEdits(vm.graph), linkErr: S.linkErr, linkWhy: S.linkWhy, arrange: arrangeOf(gscope()), onArrange: (id, xy, z, into) => call('graph:arrange', id, xy, z, into), onGroup: groupTo(gscope()), onNote: id => call('graph:note', id), onFrame: m => call('graph:frame', m) });
      main.querySelector('#graph-canvas')?.classList.toggle('signing', !!S.gsign); // the Stop sign mode: outcome cards take a click, nothing else does
      drawMarks(); syncTracesSoon(); wakeTicks(); drawWires(main); // the cards may have been built again
      if (focus === 'g-ans') { const el = $('g-ans'); if (el && document.activeElement !== el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }
    }
  };
  if (now) graphView();
  requestAnimationFrame(() => {
    drawn({ view: S.r.view, placeholder: !!main.querySelector('[aria-busy="true"]') }); // a click's page is drawn: its time stops (core/times.js)
    drawCharts(main);
    document.dispatchEvent(new Event('qchatplace')); // the question's chat panel follows its box
    mountChats(main); // the Chat tab's island: a fresh session in a new box, and one whose box left the page ends
    if (S.r.view === 'outcomes' && S.r.tab === 'plan' && outs && S.r.id) // the Plan tab draws the same graph component as home
      drawGraph(main, vm.planGraph, { scope: `plan:${S.r.id}`, sel: S.r.ticket, onPick: n => call('plan:pick', n), onOpen: n => call('plan:open', n), arrange: arrangeOf(`plan:${S.r.id}`), onArrange: (id, xy) => call('graph:arrange', id, xy), onGroup: groupTo(`plan:${S.r.id}`) });
    if (!now) { graphView(); mountChats(main); } // the graph's boxes are drawn just above: their chats mount now, not at the next draw
  });
}

// The one ticket view: beside the graph, the Plan and the Tickets list, or wide over the page (Expand). While the wide view
// is open the side one is left out, so the page has one of each form.
export function sheetFor(id, wide = false, vm = viewModel()) {
  if (!id || (S.tmodal && !wide)) return '';
  return (paneOn(globalThis.location?.search) ? paneHtml : sheetHtml)(vm.detail[id], { now: vm.now, wide, ctx: vm.sheetCtx, note: S.note, why: vm.why[id], redo: S.redo ?? {}, ci: vm.ci?.[id] ?? null, api: base(), docs: S.docs, play: S.play, preview: S.preview });
}
const railOpts = vm => ({ q: S.railQ ?? '', showDone: !!S.railDone, tab: S.r.tab ?? 'overview', app: !!native, byOut: vm.outById, ctx: vm.ctx });
function outcomesHtml(vm) {
  const outs = vm.outs;
  if (!vm.loaded) return `<nav class="rail">${railHtml(null, null, railOpts(vm))}</nav><section class="pane">${paneLoadingHtml()}</section>`;
  if (!outs.length) return `<nav class="rail">${railHtml(outs, null, railOpts(vm))}</nav><section class="pane">${noOutcomesHtml()}</section>`;
  const o = vm.outById[S.r.id];
  if (!o) return `<nav class="rail">${railHtml(outs, null, railOpts(vm))}</nav><section class="pane"><div class="center"><h2>No outcome ${esc(S.r.id ?? '')}</h2></div></section>`;
  return `<nav class="rail" aria-label="Outcomes">${railHtml(outs, o.id, railOpts(vm))}</nav><section class="pane">${headHtml(o, S.r.tab, vm.runsOf(o).length, { now: vm.now, byOut: vm.outById, ctx: vm.ctx })}${outcomeBody(o, S.r.tab, S.r.ticket, vm)}</section>`;
}
// The graph's outcome pane: the pane for the outcome picked on the graph, on the right, without Plan.
export function graphSideHtml(vm = viewModel()) {
  if (S.r.view !== 'graph' || !S.r.ticket) return '';
  const o = vm.outs?.find(x => x.id === S.r.ticket);
  if (!o) return graphTicketHtml(S.r.ticket, vm);
  if (S.askOnly === o.id) return ''; // opened from a question badge: the question shows beside the card alone
  // A finished outcome shows its done report, except on the question you opened from it.
  if (finished(o) && !(S.gtab === 'needs' && vm.paneAsks(o).some(a => a.t.id === S.gq))) return reportPaneHtml(o, S.reports[o.id], S.gtab);
  const tab = ['overview', 'needs', 'tickets', 'activity', 'chat'].includes(S.gtab) ? S.gtab : 'overview';
  const asking = tab === 'needs' && vm.paneAsks(o).length > 0; // a question shows: the pane opens wide, on its own width
  return `<aside class="gside pane${asking ? ' q' : ''}" aria-label="Outcome ${esc(o.id)}">${headHtml(o, tab, vm.runsOf(o).length, { side: true, now: vm.now, byOut: vm.outById, ctx: vm.ctx })}${outcomeBody(o, tab, null, vm, true)}</aside>`;
}
// A single ticket picked on the graph (a card's cell, a pane's row): its own pane, so no click there ends in nothing.
function graphTicketHtml(id, vm) {
  if (S.tmodal || vm.overlay || !(vm.byId[id] || S.tickets?.some(t => t.id === id))) return ''; // a cancelled ticket too: its pane says so
  return `<aside class="gside gsheet pane" aria-label="Ticket ${esc(id)}">${closeTools()}${sheetFor(id, false, vm)}</aside>`;
}
export function outcomeBody(o, tab, ticket, vm = viewModel(), side = false) {
  const kidRuns = vm.runsOf(o), now = vm.now;
  let body;
  if (tab === 'plan') {
    const sheet = sheetFor(ticket, false, vm);
    body = planTabHtml(o, { runs: kidRuns, now, avg: vm.avgMs ?? undefined, slots: vm.slotsTotal || 2, sheet, arrange: arrangeOf(`plan:${o.id}`) });
  } else if (tab === 'tickets') {
    const sheet = sheetFor(ticket, false, vm);
    body = ticketsHtml(o, { sel: ticket, filter: S.tfilter, sheet, runs: kidRuns, now, ctx: vm.ctx });
  } else if (tab === 'needs') { // what this outcome asks you, answered here
    const owned = ownedIds(o, vm.outById), mine = vm.ownAsks(o); // the outcome's own question is one of them
    const sel = ticket ?? (side && vm.paneAsks(o).some(a => a.t.id === S.gq) ? S.gq : mine.find(a => !vm.answered.some(x => x.id === a.t.id))?.t.id);
    body = `<div class="body onds">${needsHtml(mine, { rail: !side, sel, detail: vm.detail, pick: pickOf(sel), draft: S.draft[sel] ?? '', note: !!S.noteOpen[sel], sent: S.sent?.id === sel ? S.sent : null, answered: vm.answered.filter(x => owned.has(x.id)), link: id => makeHash({ view: 'outcomes', id: o.id, tab: 'needs', ticket: id }), api: base(), now, copied: S.copied, browse: vm.openIds, docs: S.docs, tabs: S.roundTab, attach: attachView(), mic: micFor('p-ans'), preview: S.preview, fcard: S.fcard, pcard: pcardOf(sel), notNow: notNowOf(vm), chat: chatOf })}</div>`;
  } else if (tab === 'chat') body = chatHtml(o); // a fresh agent session on the outcome; web/chat.js mounts it after the draw
  else if (tab === 'activity') {
    const details = Object.fromEntries(o.kids.map(k => [k.id, vm.detail[k.id]]));
    body = outcomeActivityHtml(o, { details, runs: kidRuns, now, filter: S.afilter, byId: vm.byId });
  } else body = overviewHtml(o, { detail: vm.detail, metrics: vm.metrics[o.id], runs: kidRuns, now, seen: S.seen[o.id] ?? 0, side, byOut: vm.outById });
  return body;
}

// An outcome graph is edited by hand: a click on a line between two outcomes takes it off, and on one
// workstream's graph a card drags up or down its column to set who gets slots first.
const graphEdits = g => (S.gnest || !g ? {} : { onUnlink: l => call('graph:unlink', l), ...(g.ws && !g.parked ? { onReorder: m => call('graph:order', m) } : {}) });
// The files waiting in the answer and goal boxes (views/attach.js), as the views read them.
// voice: the app can record a voice note; rec: the box recording one; play: the note that plays (views/voice.js).
const attachView = () => ({ items: S.attach, menu: S.attachMenu, drag: S.attachDrag, msg: S.attachMsg, grab: canGrab(), voice: canVoice(), rec: S.voice, play: S.play, now: Date.now() });
// The open work stream's notes for its graph header, null where the engine keeps none (no layout route, or the layout not read yet).
function streamNotesView() {
  const l = savedLayout(gscope());
  return l.ws ? { items: l.streamNotes, edit: S.snote } : null;
}
function graphOpts(vm) {
  const { selO } = vm.graphView;
  return { reading: S.vread === 'graph', sel: S.r.ticket, msg: S.gmsg, msgWhy: S.gmsgWhy, sign: S.gsign, search: S.gfind ?? null, hits: vm.hits, findAt: S.gfindAt, ws: S.r.ws ?? null, wsPause: vm.pause, wsSlots: S.r.ws ? streamSlots(S.laneCfg, S.r.ws, S.stats) : null, slotsOf: id => streamSlots(S.laneCfg, id, S.stats), pending: S.pending, tap: S.ghTap, nums: S.nums, hideDone: !!S.hideDone[S.r.ws ?? ''], read: S.readDone, anyDone: vm.outs.some(o => o.reached), ownDone: S.r.ws && S.laneCfg?.lanes ? vm.outs.some(o => o.reached && rowOf(S.laneCfg, { lane: o.head?.lane ?? null }) === S.r.ws) : vm.outs.some(o => o.reached), meters: S.missing.has('meters') ? null : S.meterOn, arrange: arrangeOf(gscope()), undo: S.gundo?.text ?? null,
    streamNotes: S.r.ws ? streamNotesView() : null,
    sheet: S.r.ticket && !selO && !vm.outById[S.r.ticket] ? sheetFor(S.r.ticket, false, vm) : '' };
}
// The mic of one answer or goal field: null where nothing can hear it (a browser, an older app), else that field's dictation.
const micFor = fid => (!canDictate() ? null : S.dict?.fid === fid ? { state: S.dict.state, why: S.dict.why ?? null } : { state: null });
const previewKey = id => JSON.stringify(Object.entries(S.preview).filter(([k]) => k.startsWith(`pg:${id}:`) || k === 'pg:route')) + JSON.stringify(S.preview[id] ?? null) + JSON.stringify(S.preview[`si:${id}`] ?? null) + JSON.stringify(S.preview[`npm:${id}`] ?? null) + JSON.stringify(openQuestion(S.detail[id]?.entries ?? [])?.body?.npm ?? null) + JSON.stringify(openQuestion(S.detail[id]?.entries ?? [])?.body?.cause ?? null) + JSON.stringify(openQuestion(S.detail[id]?.entries ?? [])?.body?.preview ?? null);
const micKey = fid => (S.dict?.fid === fid ? `${S.dict.state}:${S.dict.why ?? ''}` : '');
// What opens beside a node: the question of the picked node when it asks you.
function graphOverlay(vm) {
  const o = vm.overlay;
  if (!o) return null;
  const { n, a, id, pos } = o;
  return { kind: 'ask', node: n.id, of: id, key: `${askState(id)}|${S.copied ?? ''}|${pos?.n}/${pos?.of}|${docsKey(S.docs)}|${vm.detail[id]?.entries?.length ?? 0}|${JSON.stringify(S.roundTab[id] ?? '')}|${attachKey(id, attachView())}|${micKey('g-ans')}|${previewKey(id)}|${JSON.stringify(S.pcard[id] ?? '')}|${!!S.pcardElse[id]}|${S.qchat?.id === id}`, html: askNodeHtml(a, { pick: pickOf(id), draft: S.draft[id] ?? '', note: !!S.noteOpen[id], sent: S.sent?.id === id ? S.sent : null, pos, api: base(), split: S.split, copied: S.copied, docs: S.docs, entries: vm.detail[id]?.entries, tab: S.roundTab[id], attach: attachView(), mic: micFor('g-ans'), preview: S.preview, pcard: pcardOf(id), chat: chatOf }) };
}

export function drawNew() {
  const main = $('main');
  setCls(main, 'full');
  drawn({ view: 'new' });
  setHtml(main, soonHtml({ copied: S.copied, peek: S.peek, menu: S.pmenu, goal: S.form.title, empty: S.goalEmpty, mic: micFor('goal-text'), attach: attachView() }));
}
