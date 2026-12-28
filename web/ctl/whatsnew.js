// What's new, once after an update: at start, compare the engine's version with the one this install last opened, read the notes
// of the minor releases between them (GET /api/notes?since=), and keep the version now, so the next open shows nothing.
// The page keeps the version in local storage; inside the Mac app it is also one of the app's own settings (seenNotes), since
// the app's window may not keep local storage across a restart. The decisions are in model/whatsnew.js; S.wn holds what shows.
import { S, invalidate } from '../core/store.js';
import { register } from '../core/dispatch.js';
import { optional, base } from '../core/api.js';
import { KEYS, kept, set } from '../core/persist.js';
import { inApp, send, TYPES } from '../core/bridge.js';
import { focusAfterDraw } from '../core/mount.js';
import { whatsNew, parseVersion, changelog, planNotes } from '../model/whatsnew.js';
import { loadSettings, settings } from '../model/owner-settings.js';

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
  const was = JSON.stringify(settings());
  await loadSettings(); // the copy's own values (the older-releases site); none: neutral defaults
  if (JSON.stringify(settings()) !== was) invalidate(); // a page drawn before the values arrived draws again with them (a card that is switched on)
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
  S.wn = { ...S.wn, open: true, tab, note: null, from: UNDER[S.r?.view] ?? '' };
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

register('wn', ({ args }) => {
  const [what, n] = args;
  if (what === 'log') return openChangelog();
  if (what === 'open') return openWhatsNew(0);
  if (what === 'close') return closeWhatsNew();
  if (what === 'note') return openNote(n);
});

// Esc closes a note's detail, then the page; the arrows move between notes in the detail.
export function whatsNewKey(e) {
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
