// Writing to the page. setHtml writes only when the HTML changed; a change of only a relative time is patched into the
// text nodes in place. keepUi / restoreUi hold the focus, caret and scroll across a redraw (an open question is kept by keep.js).
// Nothing here decides what to draw or when (the store's invalidate() does).
import { timeText } from '../ui/time.js';
import { afterDraw } from './store.js';
import { morph } from './morph.js';
import { localHtml } from '../model/local-time.js';

export const $ = id => globalThis.document.getElementById(id);

// A write that would put in the same HTML is skipped, so a background load that changes nothing replaces no node: an open question
// keeps its hover, focus and scroll, and nothing flickers. Markup holds no clock (a time is an empty span), so a
// plain string compare is the whole test.
export function setHtml(el, raw) {
  if (el._raw === raw && el._html != null) return false;
  const html = localHtml(raw); el._raw = raw; // a UTC time in the engine's words reads in the reader's own time zone
  if (el._html === html) return false;
  if (el._html == null) el.innerHTML = html; else morph(el, html); // a changed page is patched in place: the same nodes stay, so a click does not rebuild the pane
  el._html = html;
  fillTimes(el);
  return true;
}

// The one place a time gets its words: every [data-since] under root says what its data-mode says at `now`. Called after every write
// and on the page's tick, so a time counts up with no draw. Writes only a text that changed.
export function fillTimes(root = globalThis.document, now = Date.now()) {
  if (!root?.querySelectorAll) return 0;
  let n = 0;
  const all = root.matches?.('[data-since]') ? [root, ...root.querySelectorAll('[data-since]')] : root.querySelectorAll('[data-since]');
  for (const t of all) { const v = timeText(Number(t.dataset.since), t.dataset.mode, now, t); if (t.textContent === v) continue; if (t.firstChild?.nodeType === 3 && !t.firstChild.nextSibling) t.firstChild.nodeValue = v; else t.textContent = v; n++; }
  return n;
}
export function setCls(el, c) { if (el.className !== c) el.className = c; }
export function setText(el, t) { if (el.textContent !== t) el.textContent = t; }

// Two animation frames on: a click's focus after the draw that follows it has landed.
export const afterPaint = fn => { const raf = globalThis.requestAnimationFrame ?? (f => setTimeout(f, 16)); raf(() => raf(fn)); };

// What a redraw of `main` must give back: the scroll of each pane and rail, the focused element's id and its caret.
export function keepUi(main, doc = globalThis.document) {
  const a = doc.activeElement;
  let sel = null; try { sel = a?.selectionStart != null ? [a.selectionStart, a.selectionEnd] : null; } catch { /* a field with no selection */ }
  return { scroll: [...main.querySelectorAll('.pane, .rail')].map(el => el.scrollTop), focus: a?.id || undefined, sel };
}
export function restoreUi(main, k, doc = globalThis.document) {
  [...main.querySelectorAll('.pane, .rail')].forEach((el, i) => { if (k.scroll[i] != null) el.scrollTop = k.scroll[i]; });
  if (!k.focus) return;
  const el = doc.getElementById(k.focus);
  if (!el) return;
  el.focus();
  if (el.setSelectionRange) { const [a, b] = k.sel ?? [el.value.length, el.value.length]; el.setSelectionRange(Math.min(a, el.value.length), Math.min(b, el.value.length)); }
}

// Focus an element once the next draw has written it (afterDraw), or two frames on when it lives in the graph's canvas layer
// (the graph draws its question box one frame after the page does). end: put the caret at the end of its text.
// No page (a test without a DOM whose draw timer fires late): nothing to focus.
const focusNow = (find, end) => { if (!globalThis.document) return; const el = find(); if (!el) return; el.focus(); if (end && el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length); };
export const focusAfterDraw = (find, { end = false } = {}) => afterDraw(() => focusNow(find, end));
export const focusAfterPaint = (find, { end = false } = {}) => afterPaint(() => focusNow(find, end));;
export const byIdFocus = (id, opts) => focusAfterDraw(() => $(id), opts);
export const selFocus = (sel, opts) => focusAfterDraw(() => globalThis.document.querySelector(sel), opts);

// Put text into a field the person may be typing in (dictation): its value and the caret, with no input event. A redraw never
// writes into a focused field, so this is how words arrive while it has the focus. False when the field is gone.
export function setField(id, value, caret = value.length) {
  const el = $(id);
  if (!el) return false;
  if (el.value !== value) el.value = value;
  try { el.setSelectionRange?.(caret, caret); } catch { /* a field with no selection */ }
  return true;
}
