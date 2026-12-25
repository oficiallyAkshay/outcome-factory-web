// What's new, once after an update: at start, compare the engine's version with the one this install last opened, read the notes
// of the minor releases between them (GET /api/notes?since=), and keep the version now, so the next open shows nothing.
// The page keeps the version in local storage; inside the Mac app it is also one of the app's own settings (seenNotes), since
// the app's window may not keep local storage across a restart. The decisions are in model/whatsnew.js; S.wn holds what shows.
import { S, invalidate } from '../core/store.js';
import { register } from '../core/dispatch.js';
import { optional, base } from '../core/api.js';
import { KEYS, kept, set } from '../core/persist.js';
import { inApp, send, TYPES } from '../core/bridge.js';
import { focusAfterDraw, $ } from '../core/mount.js';
import { whatsNew, parseVersion, changelog, planNotes } from '../model/whatsnew.js';
import { afterDraw } from '../core/store.js';
import { pushHash } from '../core/router.js';
import { hear } from '../core/did.js';
import { loadSettings } from '../model/owner-settings.js';

// What's new first shipped in 0.11.0, so an install that has no version kept but already has tickets is not fresh: it ran
// a version before 0.11.0 and missed every note since. It reads from here; no notes are older.
export const BEFORE_NOTES = '0.10.0';
const APP_WAIT_MS = 3000; // how long the start waits for the Mac app's settings before it trusts local storage alone
const appKeeps = () => !!S.app && Object.hasOwn(S.app, 'seenNotes'); // an older app has no such setting

// The app's settings arrive through window.ofApp after app:get; wait for them a short while.
async function appSettings(wait = APP_WAIT_MS) {
  if (!inApp()) return;
  if (!S.app) send(TYPES.appGet);
  for (let t = 0; !S.app && t < wait; t += 100) await new Promise(r => setTimeout(r, 100));
}

export const lastOpened = () => (appKeeps() ? S.app.seenNotes || null : kept(KEYS.lastVersion));
function keep(version) {
  set(KEYS.lastVersion, version);
  if (appKeeps()) { S.app.seenNotes = version; send(TYPES.appSet, { key: 'seenNotes', value: version }); }
}

// Run once, after the first full read (the engine's version is known then).
export async function whatsNewBoot({ wait } = {}) {
  const now = S.engine?.version;
  if (!parseVersion(now)) return null; // an engine older than the version route, or none: nothing to compare
  await appSettings(wait);
  await loadSettings(); // the copy's own values (the older-releases site); none: neutral defaults
  let last = lastOpened();
  if (!parseVersion(last)) {
    if (!S.tickets?.length) { keep(now); return null; } // a fresh install (an empty board) shows nothing
    last = BEFORE_NOTES; // an install from before What's new: show every note since it shipped
  }
  if (last === now) return null;
  let feed;
  try { feed = await optional(`notes?since=${encodeURIComponent(last)}`); } catch { return null; } // a failed read tries again next open
  if (!feed) return null; // an engine without the notes route: keep the old version, so its notes show once it has the route
  keep(now);
  const plan = whatsNew({ last, current: now, entries: feed.entries, api: base() });
  if (plan) { S.wn = { plan, open: false, tab: 0 }; invalidate('bar'); }
  return plan;
}

export function closeWhatsNew() { S.wn = S.wn?.back ?? null; invalidate('bar'); } // the changelog gives back a corner card it covered
export function openWhatsNew(tab = 0) {
  if (!S.wn) return;
  S.wn = { ...S.wn, open: true, tab, note: null, tour: null, from: UNDER[S.r?.view] ?? '' };
  invalidate('bar');
  focusAfterDraw(() => globalThis.document?.querySelector('.wn-head .btn'));
}

// The changelog from the This Mac menu: the whole feed (no since), the last 10 minor releases with features, on the same page,
// with the All switch. It keeps no version, so the corner card after the next update still shows. No notes route, a failed read
// or an empty feed: no tabs, and the page says there are no notes yet. Its Back names the page under it.
const UNDER = { home: 'Home', graph: 'Graph', needs: 'Needs you', learning: 'Learning', setup: 'Settings', outcomes: 'Outcomes', new: 'New outcome' };
export async function openChangelog() {
  let feed = null;
  try { feed = await optional('notes'); } catch { /* the page still opens, with the no-notes line */ }
  S.wn = { plan: changelog(feed?.entries, base()), open: true, tab: 0, from: UNDER[S.r?.view] ?? '', back: S.wn?.from ? S.wn.back : S.wn };
  invalidate('bar');
  focusAfterDraw(() => globalThis.document?.querySelector('.wn-head .btn'));
}

// A note's detail: open it (an id), or close it (no id).
function openNote(id) {
  if (!S.wn) return;
  S.wn = { ...S.wn, note: id || null };
  invalidate('bar');
}

// The walkthrough (Show me in the app), from the note's steps in the feed ({ target, text, until? }): the page closes, and a ring
// marks each step's control (`target`, a CSS selector). The steps name no page: while the first step's control is not on the
// page, the walkthrough looks for it on each page of PAGES in turn, a second on each. One watch runs while the walkthrough
// shows, four times a second: it keeps the ring and the card on the control as the page redraws, scrolls or opens a pane. A
// step moves on by itself when the user does what it asks: `until` "click" is a click on its control, and any other `until`
// names a part (a selector) that shows once the step is done. An action with no part of its own (an undo, a drag, a hover: the
// list is core/did.js) marks the page while the walkthrough shows, `<html data-did="undo">`, so its part is `[data-did~="undo"]`;
// the mark is cleared at each step, so an action done before its step does not count. A control that is not there leaves the card in its corner with
// the words alone. The last step's Close, or Skip, ends it.
const PAGES = ['#/graph', '#/setup'];
const LOOK_TICKS = 4; // ticks (of 250 ms) the walkthrough looks on one page for the first step's control before it tries the next
let watch = null, look = { page: 0, ticks: 0 };
const tourNote = () => planNotes(S.wn?.plan).find(x => x.id === S.wn?.tour?.id);
const tourStepNow = () => tourNote()?.steps[S.wn?.tour?.step];
const root = () => globalThis.document?.documentElement;
const unmark = () => { if (root()) delete root().dataset.did; };
hear(name => { const r = root(); if (S.wn?.tour && r) r.dataset.did = [...new Set([...(r.dataset.did ?? '').split(' ').filter(Boolean), name])].join(' '); });
function tourStep(step) {
  const n = tourNote(), s = n?.steps[step];
  if (!s) return endTour();
  unmark();
  S.wn = { ...S.wn, open: false, note: null, tour: { id: n.id, step } };
  look = { page: 0, ticks: 0 };
  invalidate('bar');
  if (!watch) { watch = setInterval(tick, 250); globalThis.document?.addEventListener('click', onClick, true); }
  afterDraw(tick);
}
function endTour() {
  clearInterval(watch); watch = null; unmark();
  globalThis.document?.removeEventListener('click', onClick, true);
  S.wn = S.wn?.back ?? null; invalidate('bar');
}
// A feed selector that does not parse marks nothing, and never throws.
const all = sel => { try { return [...document.querySelectorAll(sel)]; } catch { return []; } };
const shown = sel => (sel ? all(sel).find(x => x.getClientRects().length && !x.closest('.wn-coach')) : null);
const hits = (el, sel) => { try { return !!el?.closest?.(sel) && !el.closest('.wn-coach'); } catch { return false; } };
function onClick(e) {
  const t = S.wn?.tour, s = tourStepNow();
  if (s?.until === 'click' && hits(e.target, s.target)) setTimeout(() => { if (S.wn?.tour === t) tourStep(t.step + 1); });
}
function tick() {
  const t = S.wn?.tour, s = tourStepNow();
  if (!s) { endTour(); return; }
  if (s.until && s.until !== 'click' && shown(s.until)) return tourStep(t.step + 1);
  const ring = $('wn-ring'), coach = $('wn-coach'), el = shown(s.target);
  if (!ring || !coach) return;
  if (!el) {
    ring.hidden = true;
    if (t.step === 0 && look.page < PAGES.length && ++look.ticks > LOOK_TICKS) {
      const go = PAGES[look.page++];
      look.ticks = 0;
      if (globalThis.location?.hash !== go) pushHash(go);
    }
    return;
  }
  const r = el.getBoundingClientRect(), pad = 6;
  Object.assign(ring.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
  ring.hidden = false;
  // The card sits beside the control: to its right when there is room, else below it, else above it, always on screen.
  const W = innerWidth, H = innerHeight, cw = coach.offsetWidth, ch = coach.offsetHeight, gap = 16;
  let x = r.right + gap, y = r.top;
  if (x + cw > W - gap) { x = Math.min(Math.max(gap, r.left), W - cw - gap); y = r.bottom + gap; }
  if (y + ch > H - gap) y = Math.max(gap, r.top - ch - gap);
  Object.assign(coach.style, { left: `${x}px`, top: `${Math.max(gap, Math.min(y, H - ch - gap))}px`, right: 'auto', bottom: 'auto' });
}

register('wn', ({ args }) => {
  const [what, n] = args;
  if (what === 'log') return openChangelog();
  if (what === 'open') return openWhatsNew(0);
  if (what === 'close') return closeWhatsNew();
  if (what === 'note') return openNote(n);
  if (what === 'tour') { S.wn = { ...S.wn, tour: { id: n, step: 0 } }; return tourStep(0); }
  if (what === 'tournext') return tourStep((S.wn?.tour?.step ?? 0) + 1);
  if (what === 'tourend') return endTour();
});

// Esc closes the walkthrough, then a note's detail, then the page; the arrows move between notes in the detail.
export function whatsNewKey(e) {
  if (S.wn?.tour) { if (e.key === 'Escape') { endTour(); return true; } return false; }
  if (!S.wn?.open) return false;
  if (e.key === 'Escape') { if (S.wn.note) openNote(null); else closeWhatsNew(); return true; }
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step || !S.wn.note) return false;
  e.preventDefault?.();
  const notes = planNotes(S.wn.plan), i = notes.findIndex(x => x.id === S.wn.note);
  const next = notes[i + step];
  if (next) openNote(next.id);
  return true;
}
