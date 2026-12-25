// The update window: what it says in each phase the Mac app sends through window.ofUpdate (mac/core.swift UpdateShow).
// People see one name and one number: "Outcome Factory 0.4.3". The app, the engine and the front end are never named apart,
// and a version is always a release number, never a date. Pure: the state and the notes feed come in, plain data goes out.
import { parseVersion } from './whatsnew.js';

export const PHASES = ['available', 'downloading', 'installing', 'restarting', 'done', 'current', 'failed'];
export const PRODUCT = 'Outcome Factory';
export const MAX_NOTES = 5;

const cmp = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
const clean = v => String(v ?? '').trim().replace(/^v/, '');

// The newest release number among these, or '' when none is one (a date stamp is not one).
export function newestVersion(...list) {
  let best = null;
  for (const v of list.flat()) { const p = parseVersion(v); if (p && (!best || cmp(p, best.p) > 0)) best = { p, v: clean(v) }; }
  return best?.v ?? '';
}

// "Outcome Factory 0.4.3", or the name alone when no number is known.
export const productLabel = v => (parseVersion(v) ? `${PRODUCT} ${clean(v)}` : PRODUCT);

// What changed between the version that runs and the one the update brings: the notes feed's sentences (an older engine's
// app lines: its developer note is not for the person in the app) of the releases after `from` up to `to`, at most
// MAX_NOTES, no line twice. No `from`: the notes of `to` only.
export function updateNotes(entries, { from, to } = {}) {
  const lo = parseVersion(from), hi = parseVersion(to);
  if (!hi) return [];
  const inRange = e => { const p = parseVersion(e?.version); return p && cmp(p, hi) <= 0 && (lo ? cmp(p, lo) > 0 : cmp(p, hi) === 0); };
  const words = e => e?.sentence || e?.line; // the feed's sentence; an older engine's line
  const list = (entries ?? []).filter(e => inRange(e) && words(e) && e.audience !== 'developer');
  return [...new Set(list.map(e => String(words(e))))].slice(0, MAX_NOTES);
}

// The state as the app sent it, checked: an unknown phase is nothing; the share is 0 to 1 or none; the countdown's seconds
// and the Laters left are whole numbers from 0.
const count = (v, max = Infinity) => Math.min(max, Math.max(0, Math.round(Number(v)) || 0));
export function readUpdate(u) {
  if (!u || !PHASES.includes(u.phase)) return null;
  const p = Number(u.progress);
  return { phase: u.phase, version: clean(u.version), from: clean(u.from), progress: u.progress == null || !Number.isFinite(p) ? null : Math.min(1, Math.max(0, p)), error: u.error ? String(u.error) : '',
    seconds: count(u.seconds), laters: count(u.laters, 3) };
}

// 600 → "10:00", 5 → "0:05".
export const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// What the window shows: its title, the version line, what changed, a bar, one line, and its buttons in order (the last is
// the main one). notes: undefined while they load, [] when there are none or the read failed.
export function updatePlan(u, notes) {
  if (!u) return null;
  const ver = productLabel(u.version);
  const loading = notes === undefined, lines = loading || !notes.length ? null : notes;
  const keeps = 'Your running work keeps going.';
  switch (u.phase) {
    case 'available': return { title: 'Update available', ver, notes: lines, notesWait: loading, line: keeps, bar: null, acts: [['later', 'Later'], ['install', 'Install now']] };
    case 'downloading': {
      const pct = u.progress == null ? null : Math.round(u.progress * 100);
      return { title: 'Downloading update', ver, notes: null, notesWait: false, line: pct == null ? `Starting the download. ${keeps}` : `${pct}% downloaded. ${keeps}`, bar: pct == null ? 'busy' : pct, acts: [['hide', 'Hide']] };
    }
    case 'installing': return { title: 'Installing update', ver, notes: null, notesWait: false, line: `Almost done. ${keeps}`, bar: 'busy', acts: [['hide', 'Hide']] };
    case 'restarting': {
      const later = u.laters >= 3 ? 'Later waits 10 more minutes, 3 times at most.' : u.laters === 1 ? 'Later waits 10 more minutes, 1 more time.'
        : u.laters ? `Later waits 10 more minutes, ${u.laters} more times.` : 'Running work keeps going.';
      return { title: 'Restarting to finish the update', ver, notes: null, notesWait: false, line: `${PRODUCT} restarts in ${clock(u.seconds)}. ${later}`, bar: null,
        acts: [u.laters ? ['later', 'Later'] : ['hide', 'Hide'], ['always', 'Always update automatically'], ['restart', 'Restart now']] };
    }
    case 'done': return { title: 'Update installed', ver, notes: lines, notesWait: false, line: `${ver} is ready to use.`, bar: null, acts: [['close', 'Done']] };
    case 'current': return { title: 'You have the latest version', ver, notes: null, notesWait: false, line: '', bar: null, acts: [['close', 'Done']] };
    case 'failed': return { title: 'Update failed', ver, notes: null, notesWait: false, line: u.error || 'The update did not install.', bar: null, acts: [['close', 'Close'], ['install', 'Try again']] };
    default: return null;
  }
}
