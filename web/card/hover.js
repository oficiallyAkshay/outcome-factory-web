// The hover chain, the pops and the link line. attachCards(getModel) runs once per page; its listeners are the page dispatcher's
// hooks (core/dispatch.js on), and a click on a card's link is the graph controller's (ctl/graph.js onCardLink). Its periodic work (a cell's age, the step rotation, the clean-up of a pop whose card was redrawn, the scribble's restart) is
// one tick of web/card/tick.js; the step flip runs from the rotation, and from flipCheck(root) after a draw (card/steps.js).
import { S } from '../core/store.js';
import { on } from '../core/dispatch.js';
import { STEP_ROTATE_MS, AGE_TICK_MS, POP_WATCH_MS, POP_CLOSE_MS } from '../core/timing.js';
import { cardHtml } from './view.js';
import { stepPanelHtml } from './step-panel.js';
import { pickPreview, placePreview } from './pick-panel.js';
import { pickOf } from '../model/pick.js';
import { base } from '../core/api.js';
import { morph } from '../core/morph.js';
import { fillTimes } from '../core/mount.js';
import { localHtml } from '../model/local-time.js';
import { ticker } from './tick.js';
import { rotateSteps, showTurn } from './steps.js';
import { wakeScribble } from './scribble.js';
import { syncTracesSoon } from '../ui/cells.js';
import { drawWires, lightBlockers } from './wires.js';

// What the one tick works on: a timed text, a rotating step, an open pop or tip, a review canvas. With none on the page the tick stops.
const TICKED = '[data-since], span[data-all], .oc-pop.on, .oc-tk-tip, canvas.oc-anim, .oc-badge.filed';
// Start the tick if the page now holds something it works on (the draw calls it after every write).
export const wakeTicks = () => ticker.wake();

// What opens an outcome's card beside it: a child's row on a card, and a row of another work stream's list on the graph (render.js .pt-row).
const KID = '.oc-kid, .pt-row', HOST = '.oc, .ptip';
// ---- The hover chain ----------------------------------------------------------------------------------------
// A child's card opens to the right of the card it sits in, and stays while the pointer is on the child or on that
// card; its own children open the next card out. The hovered child stays lit, its siblings and every other card fade,
// and a line joins the child to its card. Everything closes a moment after the pointer leaves.
// Where a child's card opens: to the right of the card it sits in; to the left when the chain would leave the window and the left has room.
export function popLeft(card, w, vw, gap = 14, edge = 8) {
  const right = card.right + gap, left = card.left - gap - w;
  const at = right + w <= vw - edge || left < edge ? right : left;
  return Math.max(edge, Math.min(at, vw - w - edge));
}
// popLeft, or null when neither side has room: a pop never lies on the card it opens from, where it would cover the cells you aim at.
export function popSpot(card, w, vw) {
  const x = popLeft(card, w, vw);
  return x < card.right && x + w > card.left ? null : x;
}
// The child card at full width when it has room, else 420 px wide (w), so a tight window still opens it. x null: no room at either.
export function popFit(card, full, vw) {
  const x = popSpot(card, full, vw);
  return x != null || full <= 420 ? { x, w: null } : { x: popSpot(card, 420, vw), w: 420 };
}
// A cell's tip is one box for the whole page, set beside the card (never on it), so it never covers the hovered row, its title or the cells
// next to it, and two never show at once. It goes to the right of the card, else to the left, level with the cell, kept inside the window.
// When neither side holds its width, it narrows to the wider side (down to min) and stays beside the card. When no side holds even that
// (a narrow window), it goes above or below, never on the hovered row: of those places, the one that covers the least of the card, so
// the card's other lines stay in reach (below or above the whole card when the window holds it). `width` is the width to draw it at:
// the caller measures its height again.
export function tipPlace(cell, card, size, view, gap = 12, edge = 8, min = 260) {
  const top = Math.max(edge, Math.min(cell.top + cell.height / 2 - size.height / 2, view.height - size.height - edge));
  const roomR = view.width - edge - card.right - gap, roomL = card.left - gap - edge;
  if (roomR >= size.width) return { left: card.right + gap, top, width: size.width };
  if (roomL >= size.width) return { left: card.left - gap - size.width, top, width: size.width };
  const w = Math.floor(Math.max(roomR, roomL));
  if (w >= min) return { left: roomR >= roomL ? card.right + gap : edge, top, width: w };
  const left = Math.max(edge, Math.min(card.left, view.width - size.width - edge)), h = size.height, fit = y => Math.max(edge, Math.min(y, view.height - h - edge));
  const clear = y => y + h <= cell.top || y >= cell.top + cell.height, over = y => Math.max(0, Math.min(y + h, card.bottom) - Math.max(y, card.top));
  const tops = [card.bottom + gap, card.top - gap - h, cell.top + cell.height + gap, cell.top - gap - h].map(fit).filter(clear);
  const best = tops.reduce((a, y) => (a == null || over(y) < over(a) ? y : a), null);
  return { left, top: best ?? fit(cell.top + cell.height + gap), width: size.width };
}
// The tip box: filled from the hovered cell's own tip, kept current on the page's one tick while shown, and gone when the cell goes.
// A Done-when line (data-line) opens its line card the same way, on hover or on keyboard focus: the
// card takes the pointer (it never scrolls: it grows to hold its lines), and it stays while the pointer crosses to it; it closes on Esc, when the
// pointer leaves both, and when focus leaves the line.
// The outcome panel's lines (views/outcome.js) open the same card: their row names its outcome (data-of) and its line number (data-line).
const LINE = '.oc-row[data-line], .dw-r[data-line]';
// The box's markup. The panel is patched in place (core/morph.js), so a redraw keeps the focused control, the drawn chart and every
// open fold on their own nodes; markup that did not change is left as it is. The proof editor's form is written whole (its fields
// change shape with each switch), and what was open in it opens again.
// A control that had the focus keeps it (found again by its data-act); one drawn disabled (a check on its way) hands it to the box,
// which gives it back when the control is ready again, so a keyboard user stays on Check now.
const drawn = new WeakMap(), edited = new WeakSet();
let drawing = false;
function draw(box, raw, edit = false) {
  const html = localHtml(raw);
  if (drawn.get(box) === html) return;
  const a = document.activeElement, had = box.contains(a) ? (a === box ? box.dataset.back ?? '' : a.dataset?.act ?? '') : null;
  drawing = true;
  if (edit || edited.has(box)) {
    const open = new Set([...box.querySelectorAll('details[open][data-k]')].map(d => d.dataset.k));
    box.innerHTML = html;
    for (const d of box.querySelectorAll('details[data-k]')) if (open.has(d.dataset.k)) d.setAttribute('open', '');
  } else morph(box, html);
  if (edit) edited.add(box); else edited.delete(box);
  drawn.set(box, html);
  const now = document.activeElement;
  if (had !== null && !(now !== box && box.contains(now) && !now.disabled)) {
    const el = had ? box.querySelector(`[data-act="${had}"]:not([disabled])`) : null;
    if (el) { el.focus(); delete box.dataset.back; } else { if (had) box.dataset.back = had; box.tabIndex = -1; box.focus(); }
  }
  drawing = false;
  fillTimes(box);
  // A proof's charts are drawn by the library, loaded the first time a panel holds one; the marked reading is kept by the box.
  if (box.querySelector('[data-pc]')) import('./proof-chart.js').then(m => m.drawProofCharts(box));
}
// What Tab stops at: the line card is a child of the body, so Tab from its line (and from its last control) is led by hand.
const TABBABLE = 'button:not([disabled]):not([tabindex="-1"]), a[href], summary, input:not([disabled]), select, textarea, [tabindex="0"]';
// A control the page holds but does not show (a closed panel's button) is no Tab stop.
const shown = el => !el.checkVisibility || el.checkVisibility({ visibilityProperty: true });
const editor = { at: () => null, html: () => '', end: () => {} }; // the proof editor is the Edit proof drawer now (ctl/proof.js), not a card
// Reads tickets in full (ctl/proof.js): a panel that opens shows every check-in of its step, and the question its pick answered.
let readDetail = () => {};
export const useDetailReader = f => { readDetail = f; };
// The proof card's chat (ctl/pchat.js): active() while it is open, state(of, n) -> { open, has } for the header's button, place() sets the
// panel beside the box, close() ends it. While it is open the card stays: pointer, focus and the clean-up leave it where it is.
let chatApi = { active: () => false, state: () => null, place: () => {}, close: () => {} };
export const useChat = a => { chatApi = a; };
export const lineBox = () => tipsNow?.box() ?? null;
const TIP_REST_MS = 350;
// Whether a line's card has room beside its outcome card (tipPlace's narrowest width, on either side).
const beside = tk => { const c = tk.closest('.oc, .oc-pop, .dwl')?.getBoundingClientRect(); return !c || Math.max(innerWidth - 8 - c.right - 12, c.left - 12 - 8) >= 260; };
const TIPPED = `.oc-tk[data-tk], .oc-row[data-why], ${LINE}, .oc-kid[data-why]`;
const NEAR = `.oc-tk, .oc-row[data-why], ${LINE}, .oc-kid[data-why]`;
// A cell's hover is written inside the cell's own link, where a link cannot sit: a <b data-href> of it becomes a link in the box. A ticket opens
// as a card's cell does; a web address opens in the browser.
export const tipLinks = html => html.replace(/<b data-href="([^"]*)"(?: data-tk="([^"]*)")?>([^<]*)<\/b>/g, (_, href, tk, text) => `<a class="tip-go" href="${href}"${tk ? ` data-oc-go data-tk="${tk}"` : ' target="_blank" rel="noopener"'}>${text}</a>`);
// A box that holds something to press stays while the pointer goes to it.
const STAYS = '.oc-lt, .oc-go';
function cellTips() {
  let box = null, src = null, shut = 0, rest = 0;
  const pinned = () => !!box?.classList.contains('editing');
  // Kept: a card just saved stays where it is, its new count in view, until the pointer enters it (then it is a hover card again),
  // a press lands outside it, or Esc.
  const kept = () => !!box?.classList.contains('kept');
  // A Check now refusal belongs to the card it answered: the card closed, it goes (a card opened again asks afresh).
  // shut and rest are 0 when no timer waits (fill reads them): the pause before a card closes, and the rest before it switches lines.
  const calm = () => { clearTimeout(shut); clearTimeout(rest); shut = rest = 0; };
  const hide = () => {
    calm(); if (pinned()) editor.end();
    const k = box?.dataset.n ? `${box.dataset.of}:${box.dataset.n}` : null; if (k && S.pcheck?.[k] && !S.pcheck[k].busy) delete S.pcheck[k];
    chatApi.close({ focus: false }); src = null; box?.remove(); box = null;
  };
  // A line card under the pointer stays, also when a redraw (a save) replaced the row it opened from.
  const held = () => chatApi.active() || pinned() || kept() || !!box?.contains(document.activeElement) || (!!box?.dataset.n && !!box.matches(':hover')) || (!!src?.isConnected && (src.matches(':hover') || src.matches(':focus') || !!box?.matches(':hover')));
  // A line's card by its outcome and line number: the editor while it edits that line, else the line card.
  const lineCard = (of, l) => {
    if (!l?.card) return null;
    const at = editor.at(), edit = !!at && at.of === of && at.n === l.n;
    // The tab chosen on this card stays through its live redraws until the card closes (the box holds it).
    const tab = box?.dataset.n === String(l.n) && box.dataset.of === of ? box.dataset.tab : undefined;
    const ask = l.met ? l.card.pick : null, pick = ask ? pickOf(ask, S.detail?.[ask.ticket], { api: base() }) : null;
    return { html: edit ? editor.html(l) : stepPanelHtml(l, { check: S.pcheck?.[`${of}:${l.n}`], tab, pick, chat: chatApi.state(of, l.n) }), lt: true, of, n: l.n, edit, asked: ask?.ticket };
  };
  const lineOf = (of, n) => { const m = models().get(of); return m?.lines?.find(x => x.n === n) ?? m?.byN?.[n - 1]; };
  // What the box holds for an element: a Done-when line's card, built from its outcome's card model (the row's place among the
  // card's rows is its place in the model's lines), else the element's own tip.
  const content = tk => {
    if (tk.matches('.dw-r[data-line]')) return lineCard(tk.dataset.of, lineOf(tk.dataset.of, +tk.dataset.line));
    if (tk.matches('.oc-row[data-line]')) {
      const rows = [...(tk.parentElement?.children ?? [])].filter(x => x.matches('.oc-row')), of = tk.closest('[data-oc]')?.dataset.oc;
      const c = lineCard(of, models().get(of)?.lines?.[rows.indexOf(tk)]);
      if (c) return c;
    }
    let t = tk.querySelector(':scope > .oc-tip');
    if (!t && tk.dataset.tip) { const w = document.createElement('div'); w.innerHTML = tk.dataset.tip; t = w.firstElementChild; if (t) showTurn(t); } // the graph's cells carry the hover as text (card/view.js withLazyTips)
    if (!t) return null;
    const html = tipLinks((fillTimes(tk), fillTimes(t), t.innerHTML));
    return { html, lt: false, go: html.includes('class="tip-go"') };
  };
  // The tick shuts a card nothing holds, but not inside a pause the pointer is given: on its way from the line to the card (to Check
  // now) it crosses the gap between them, and resting on the next line it waits for the switch. Those timers end the pause themselves.
  const fill = () => {
    if (!box || pinned()) return;
    if (!held()) { if (!shut && !rest) hide(); return; }
    const c = box.dataset.n ? lineCard(box.dataset.of, lineOf(box.dataset.of, +box.dataset.n)) : content(src); if (!c) return;
    const was = box.offsetHeight;
    draw(box, c.html, c.edit);
    if (box.offsetHeight !== was) keepIn();
    placePreview(box);
  };
  // Kept inside the window. A panel taller than the window scrolls (.tall); any other never does.
  const tall = () => { box.classList.remove('tall'); box.classList.toggle('tall', box.offsetHeight > innerHeight - 16); };
  const keepIn = () => { if (chatApi.active()) return; const at = box.scrollTop; tall(); box.scrollTop = at; box.style.top = `${Math.max(8, Math.min(parseFloat(box.style.top) || 8, innerHeight - box.offsetHeight - 8))}px`; };
  // The line card drawn again from the card model (the editor opened, a field changed shape, a save came back), kept inside the window.
  const refresh = () => {
    if (!box?.dataset.n) return;
    const c = lineCard(box.dataset.of, lineOf(box.dataset.of, +box.dataset.n)); if (!c) return;
    draw(box, c.html, c.edit); box.classList.toggle('editing', c.edit); box.setAttribute('role', c.edit ? 'dialog' : 'tooltip');
    if (c.edit) box.setAttribute('aria-label', 'Edit the proof'); else box.removeAttribute('aria-label');
    keepIn();
  };
  const show = tk => {
    const c = content(tk); if (!c) return;
    ticker.wake(); src = tk; box = document.createElement('div'); box.className = `oc-tip oc-tk-tip${c.lt ? ' oc-lt lx' : c.go ? ' oc-go' : ''}`; box.setAttribute('role', 'tooltip'); draw(box, c.html, c.edit); document.body.append(box);
    if (c.n != null) { box.dataset.of = c.of ?? ''; box.dataset.n = c.n; }
    tall();
    const host = tk.closest('.oc, .oc-pop, .dwl') ?? tk, at = (w = box.offsetWidth) => tipPlace(tk.getBoundingClientRect(), host.getBoundingClientRect(), { width: w, height: box.offsetHeight }, { width: innerWidth, height: innerHeight });
    let p = at();
    if (p.width !== box.offsetWidth) { box.style.width = `${p.width}px`; tall(); p = at(p.width); } // narrowed to fit beside the card: placed again at its new height
    box.style.left = `${p.left}px`; box.style.top = `${p.top}px`; box.style.visibility = 'visible';
    if (c.lt && c.of) readDetail([c.of, c.asked].filter(Boolean)); // once, as it opens
  };
  // A card that grew when text was opened stays inside the window.
  // A picture or a video has its height once it is read.
  for (const grown of ['toggle', 'load', 'loadedmetadata']) on(grown, e => { if (box && e.target !== document && box.contains(e.target)) keepIn(); }, { capture: true });
  on('mouseover', e => {
    if (chatApi.active()) return; // the chat is open: the card stays on its line
    if (box?.contains(e.target)) { calm(); box.classList.remove('kept'); return; } // the pointer reached the line card: it stays
    if (pinned() || kept()) return; // it is being edited, or was just saved
    const tk = e.target.closest?.(TIPPED);
    if (!tk) {
      if (!box) { clearTimeout(rest); rest = 0; }
      if (src && !e.target.closest?.(NEAR)) { if (box?.matches(STAYS)) { clearTimeout(shut); shut = setTimeout(hide, POP_CLOSE_MS); } else hide(); }
      return;
    }
    clearTimeout(rest); rest = 0;
    if (tk === src) { clearTimeout(shut); shut = 0; return; }
    // An open line card does not give way to what the pointer only crosses on its way to it (the row's ticket cells, the next
    // row): the pointer has to rest there.
    if (box?.matches(STAYS)) { clearTimeout(shut); shut = 0; rest = setTimeout(() => { rest = 0; if (tk.isConnected) { hide(); show(tk); } }, TIP_REST_MS); return; }
    // A line whose card has no room beside its outcome card (a narrow window) opens it only once the pointer rests there: that card
    // lies over the outcome card's other lines, so one opened by a pointer on its way down to a later line would cover the line it aims at.
    hide(); if (tk.matches(LINE) && !beside(tk)) rest = setTimeout(() => { rest = 0; if (tk.isConnected && tk.matches(':hover')) show(tk); }, TIP_REST_MS); else show(tk);
  });
  on('focusin', e => { if (pinned() || chatApi.active()) return; const tk = e.target.matches?.(`${LINE}, .oc-row[data-why], .oc-kid[data-why]`) ? e.target : null; if (tk && tk !== src) { hide(); show(tk); } });
  on('focusout', e => { if (pinned() || drawing || chatApi.active()) return; if ((src && e.target === src && !box?.contains(e.relatedTarget)) || (box?.contains(e.target) && !box.contains(e.relatedTarget) && e.relatedTarget !== src)) hide(); });
  // Tab from a line with an open card goes to the card's first control; Shift+Tab from that control goes back to the line; Tab from its
  // last control goes to what follows the line on the page.
  on('keydown', e => {
    if (e.key !== 'Tab' || !box?.classList.contains('oc-lt') || pinned() || chatApi.active() || !src?.isConnected) return;
    const inBox = [...box.querySelectorAll(TABBABLE)], at = inBox.indexOf(e.target);
    const go = el => { if (!el) return; e.preventDefault(); el.focus(); };
    if (e.target === src && !e.shiftKey) go(inBox[0]);
    else if (e.target === box) go(e.shiftKey ? src : inBox[0]);
    else if (at === 0 && e.shiftKey) go(src);
    else if (at >= 0 && at === inBox.length - 1 && !e.shiftKey) { const page = [...document.querySelectorAll(TABBABLE)].filter(x => x === src || (!box.contains(x) && shown(x))); go(page[page.indexOf(src) + 1]); }
  }, { capture: true });
  // Esc shuts the line card first; while it edits, Esc drops the edit and the card shows the proof again.
  on('keydown', e => { if (e.key !== 'Escape' || !box?.matches(STAYS)) return; e.stopPropagation(); if (pinned()) { editor.end(); refresh(); } else hide(); }, { capture: true });
  // Work, Proof and Timeline: a press, or the arrow keys, Home and End on a tab, change the tab; the box keeps the choice until it closes.
  const pick = (tab, focus) => { if (!box || pinned() || !tab) return; box.dataset.tab = tab; refresh(); if (focus) box.querySelector(`[data-tab="${tab}"]`)?.focus(); };
  on('click', e => { const b = e.target.closest?.('[data-tab]'); if (b && box?.contains(b)) pick(b.dataset.tab, true); });
  on('keydown', e => {
    const b = e.target.closest?.('[data-tab]'); if (!b || !box?.contains(b)) return;
    const tabs = [...box.querySelectorAll('[data-tab]')].map(x => x.dataset.tab), at = tabs.indexOf(b.dataset.tab);
    const to = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); e.stopPropagation(); pick(tabs[to], true); }
  }, { capture: true });
  on('mouseleave', () => { if (!pinned() && !kept() && !chatApi.active()) hide(); });
  on('pointerdown', e => { if (kept() && !chatApi.active() && !box.contains(e.target)) hide(); }); on('wheel', e => { if (!box?.contains(e.target) && !pinned() && !chatApi.active()) hide(); });
  return { fill, hide, refresh, keep: () => box?.classList.add('kept'), box: () => box };
}
// getModel() -> { get(id) }: the card model of an outcome by id (built once per view model by the caller).
let models = () => ({ get: () => undefined }), attached = false, close = () => {}, tipsNow = null;
// Close every pop and the cell tip (a route change, a click on a card's link).
export const closePops = () => close();
// The line card drawn again from the card model now (the editor's open, field change and save), and the box it is drawn in.
export const refreshLineCard = () => tipsNow?.refresh();
export const keepLineCard = () => tipsNow?.keep();
export function attachCards(getModel) {
  models = getModel;
  if (attached) return; attached = true;
  pickPreview(document); // the preview of an option not picked, placed beside the panel
  const pops = [], link = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  link.id = 'oc-link'; document.body.appendChild(link);
  const popAt = d => { if (!pops[d]) { const p = document.createElement('div'); p.className = 'oc-pop'; p.dataset.depth = d; pops[d] = document.body.appendChild(p); } return pops[d]; };
  const unfocus = p => { p._kid?.classList.remove('focus'); p._kid?.parentElement?.classList.remove('focusing'); };
  const drawLinks = () => { link.innerHTML = pops.filter(p => p?.classList.contains('on') && p._kid?.isConnected).map(p => {
    const a = p._kid.getBoundingClientRect(), b = p.firstElementChild.getBoundingClientRect();
    const R = b.left >= a.right, x1 = R ? a.right : a.left, y1 = a.top + a.height / 2, x2 = R ? b.left : b.right, y2 = Math.min(Math.max(y1, b.top + 14), b.bottom - 14), mx = (x1 + x2) / 2; // a card that had no room on the right opens on the left
    return `<path d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/><circle cx="${x1}" cy="${y1}" r="3"/><circle cx="${x2}" cy="${y2}" r="3"/>`; }).join(''); };
  const keepTo = d => { pops.forEach((p, i) => { if (i > d && p) { p.classList.remove('on'); unfocus(p); p._kid = null; } }); drawLinks();
    if (d < 0) { document.body.classList.remove('oc-focus'); document.querySelectorAll('.oc-keep').forEach(n => n.classList.remove('oc-keep')); } };
  const tips = cellTips(), fillTip = tips.fill; tipsNow = tips;
  close = () => { tips.hide(); keepTo(-1); };
  let t = null;
  const open = (kid, d) => { clearTimeout(t); keepTo(d); const p = popAt(d); if (p._kid === kid && p.classList.contains('on')) { if (kid.closest('.oc-keep')) document.body.classList.add('oc-focus'); return; }
    const m = models().get(kid.dataset.kidId); if (!m) return;
    { const c0 = kid.closest(HOST)?.getBoundingClientRect(); if (!kid.isConnected || !c0 || !c0.width || !c0.height) return; } // a card with no box (hidden or just redrawn) has nowhere to open beside
    unfocus(p); p._kid = kid; kid.classList.add('focus'); kid.parentElement.classList.add('focusing');
    if (!d) { document.querySelectorAll('.oc-keep').forEach(n => n.classList.remove('oc-keep')); kid.closest('.gn')?.classList.add('oc-keep'); document.body.classList.add('oc-focus'); }
    p.innerHTML = localHtml(cardHtml(m)); fillTimes(p); const card = kid.closest(HOST).getBoundingClientRect(), r = kid.getBoundingClientRect();
    p.style.width = ''; const { x, w } = popFit(card, p.offsetWidth || 630, innerWidth);
    if (w) p.style.width = `${w}px`;
    if (x == null) return keepTo(d - 1);
    p.style.left = `${x}px`; p.style.top = `${Math.max(12, Math.min(r.top - 10, innerHeight - p.offsetHeight - 12))}px`;
    p.classList.add('on'); drawLinks(); drawWires(p); wakeScribble(); syncTracesSoon(); ticker.wake(); };
  // A cell's time counts on the page, drawn or not: the text is patched in place and never asks for a new picture.
  const tickAge = () => fillTimes();
  on('mouseover', tickAge);
  // One interval for all of it. A redraw replaces the card a pop belongs to; a pop whose child is gone closes instead of hanging where it was.
  ticker.add(tickAge, AGE_TICK_MS);
  ticker.add(fillTip, AGE_TICK_MS); // the shown tip follows its cell's age and state
  ticker.add(() => rotateSteps(document), STEP_ROTATE_MS);
  ticker.add(() => { if (pops.some(p => p?.classList.contains('on') && p._kid && !p._kid.isConnected)) keepTo(-1); }, POP_WATCH_MS);
  ticker.add(() => document.querySelectorAll('.oc-badge.filed').forEach(b => { if (+b.dataset.until <= Date.now()) b.remove(); }), AGE_TICK_MS);
  ticker.add(wakeScribble, AGE_TICK_MS); // a draw that added a canvas.oc-anim gets its animation within a second even if nobody called wakeScribble
  ticker.need = () => !!document.querySelector(TICKED); ticker.wake(); wakeScribble();
  on('mouseover', e => {
    const inPop = e.target.closest('.oc-pop'), d = inPop ? +inPop.dataset.depth + 1 : 0, kid = e.target.closest(KID);
    if (kid && !e.target.closest('.oc-tk')) return open(kid, d); // a row's cell shows its own tip, not the child's card
    clearTimeout(t); t = setTimeout(() => keepTo(inPop ? d - 1 : -1), POP_CLOSE_MS); });
  on('wheel', () => { if (!document.querySelector('.oc-pop:hover')) keepTo(-1); });
  // The pointer or the focus went to another window: no mouseover comes to close the card, so the graph behind it is no longer muted.
  const unmute = () => document.body.classList.remove('oc-focus');
  globalThis.window?.addEventListener?.('blur', unmute); document.documentElement.addEventListener('mouseleave', unmute);
  // A card shows its lines only while it runs or on hover: the hover draws their wires, once the lines have a box.
  const wireCard = e => { const c = e.target.closest?.('.oc'); if (c) drawWires(c); };
  on('mouseover', wireCard); on('focusin', wireCard);
  // Hovering a held cell lights the cells it waits on, and its wires; leaving it puts them out.
  let held = null;
  const lightHeld = e => { const tk = e.target.closest?.('.oc-tk[data-waits]') ?? null; if (tk === held) return; held = tk; lightBlockers(tk); };
  on('mouseover', lightHeld); on('focusin', lightHeld); on('mouseleave', () => { held = null; lightBlockers(null); });
  // A card's opened lines that reach under a graph toolbar lie over it while they are open (graph.css .gcanvas.over-tools). At a narrow
  // width the toolbars sit at the foot, or in a column beside a pane, and covered the bottom lines, so a proof there could not be
  // reached. The meters strip hangs out of the tools' box (above it at the foot, below it at the top), so it is a toolbar of its own here,
  // as in graph/camera.js. Only then: under every other card the canvas keeps its place below the toolbars.
  const liftRows = () => {
    const rows = [...document.querySelectorAll('.gcanvas .oc:is(:hover, :focus-within) .oc-rows')], cv = rows[0]?.closest('.gcanvas') ?? null;
    const floats = cv ? [...cv.parentElement.querySelectorAll('.gfloat, .gmtrs')].map(f => f.getBoundingClientRect()).filter(b => b.height > 0) : [];
    const over = rows.some(x => { const r = x.getBoundingClientRect(); return r.height > 0 && floats.some(b => r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom); });
    for (const c of document.querySelectorAll('.gcanvas.over-tools')) if (c !== cv || !over) c.classList.remove('over-tools');
    if (over) cv.classList.add('over-tools');
  };
  on('mouseover', liftRows); on('focusin', liftRows); on('focusout', liftRows); on('mouseleave', liftRows);
}
