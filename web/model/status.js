// The live line, the name in the window bar and the saved snapshot. Pure.
import { POLL_MS } from '../core/timing.js';
import { ago } from './words.js';

// The live line. state: loading | live | polling | offline. Age is the time since the last good read.
// The name in the window bar: the person's own name for their factory, else the product name.
export const NAME_MAX = 40;

export const factoryName = s => String(s ?? '').trim().slice(0, NAME_MAX) || 'Outcome Factory';

// The live line. state: loading | live | polling | offline. Age is the time since the last good read.
// An engine that answers with an HTTP error is not silent: its error text carries "HTTP <code>" and, after a colon, its reason.
export const errorCode = error => /HTTP (\d{3})/.exec(error ?? '')?.[1] ?? null;
export const errorReason = error => /HTTP \d{3}: (.+)$/s.exec(error ?? '')?.[1]?.trim() || null;

// A read the engine refused (core/away.js) makes the bar say so at once, even while the stream still says it is connecting.
export const shownState = (live, away) => (away ? 'offline' : live);

export function liveLine(state, age, code = null) {
  if (state === 'loading') return { tone: 'neutral', word: 'Connecting', text: 'Reading Outcome Factory…' };
  if (state === 'live') return { tone: 'ok', word: 'Live', text: '' };
  if (state === 'polling') return { tone: 'warn', word: 'Connecting', text: `Reading Outcome Factory every ${POLL_MS / 1000} seconds.` };
  // Not "Paused": that word means a workstream the owner paused, and the engine is only out of reach (a restart or a crash).
  if (code) return { tone: 'bad', word: age == null ? `Error ${code}` : `Error ${code} · data from ${ago(age)}`, text: `Outcome Factory answered with error ${code}.` };
  return { tone: 'bad', word: age == null ? 'Not answering' : `Not answering · data from ${ago(age)}`, text: age == null ? 'Outcome Factory does not answer.' : `Outcome Factory does not answer. This is what it said ${ago(age)}.` };
}

// Paused keeps the data on screen: the page shows the last answer it had, from this visit or the one before.
// Only an engine that never answered (no data at all) fills the page with the error.
export const fullPageError = (live, hasData) => live === 'offline' && !hasData;

export const snapPack = ({ tickets, lanes, next, runs, stats }, at) => JSON.stringify({ v: 1, at, tickets, lanes, next, runs, stats });

// Does the snapshot fit the browser's store? A store keeps about 5 million characters for the page and refuses a write past that, so a
// board whose text is larger could never be kept: the text of it is not built at all. Walks the rows with no text built and stops at the limit.
export const SNAP_MAX_CHARS = 2_500_000;
export function snapFits(v, limit = SNAP_MAX_CHARS) {
  let n = 0;
  const walk = x => {
    if (n > limit) return;
    if (typeof x === 'string') n += x.length + 2;
    else if (x !== null && typeof x === 'object') { for (const k in x) { n += k.length + 4; walk(x[k]); if (n > limit) return; } }
    else n += 5;
  };
  walk(v);
  return n <= limit;
}

// A saved board that holds the demo's or the samples' tickets (their source) is made up, never the real board.
export const madeUp = tickets => Array.isArray(tickets) && tickets.some(t => t?.source === 'demo' || t?.source === 'sample');

// The open work of a board that is too big to keep whole: every ticket not finished, and the tickets of an open outcome.
const SHUT = new Set(['done', 'cancelled', 'canceled']);
export function snapSmall(tickets = []) {
  const open = new Set(tickets.filter(t => !SHUT.has(t.stage)).map(t => t.id));
  const top = new Map(tickets.map(t => [t.id, t.parent ?? null]));
  const root = id => { let at = id, n = 0; while (top.get(at) && n++ < 20) at = top.get(at); return at; };
  const live = new Set([...open].map(root));
  return tickets.filter(t => open.has(t.id) || live.has(root(t.id)));
}

export function snapUnpack(text) {
  try { const s = JSON.parse(text); return s?.v === 1 && Array.isArray(s.tickets) && Number.isFinite(s.at) ? s : null; } catch { return null; }
}
