// Times in markup, one place. A relative time or a live duration never reaches markup as text: a view writes rel(at, mode), an empty
// <span data-since data-mode>, and the page's one ticker fills it (core/mount.js fillTimes). So a view draws the same HTML at any clock
// (docs/architecture/front-end.md, rule 1). The text functions (ago, dur, when ...) are pure and live in model/words.js: the clock is an argument.
import { ago, duration, counter, dayLabel, when, doneAbout, greeting } from '../model/words.js';
import { esc } from './html.js';

// What each data-mode says. since is a moment (ms), except for mode "eta", where it is the time left.
export const MODES = {
  ago: (since, now) => ago(now - since),
  dur: (since, now) => duration(now - since),
  for: (since, now) => counter(now - since),
  day: (since, now) => dayLabel(since, now),
  when: (since, now) => when(since, now),
  sum: (since, now, el) => duration(Number(el?.dataset?.base ?? 0) + Number(el?.dataset?.n ?? 0) * now - since), // a total over runs still going: base + the sum of (now - start)
  eta: (since, now) => doneAbout(now + since, now),
  sago: (since, now) => (now - since < 5000 ? 'just now' : `${duration(now - since, 'short')} ago`), // the step panel: 32m ago
  sfor: (since, now) => (now - since < 3000 ? '' : duration(now - since, 'short')), // the step panel: queued or checking for 41s
  soon: (since, now) => (since > now ? `Next in ${duration(since - now, 'short')}` : 'Due now'), // the step panel: its next check
  left: (since, now) => (since > now ? duration(since - now, 'short') : 'due'), // the pill of a watched proof on the outcome card: 43m
  greet: (_since, now) => greeting(now),
  age: (since, now) => `Updated ${duration(Math.max(0, now - since))} ago`, // Home: how old the figures are, counting
  next: (since, now) => (since > now ? `next in about ${duration(since - now)}` : 'next is late'), // Home: the time to the next update; past it, the source is late
};

export const timeText = (since, mode, now, el = null) => (MODES[mode] ?? MODES.ago)(since, now, el);

// The one markup for a time that depends on the clock: no text, only the moment and the mode. cls adds classes.
export const rel = (since, mode = 'ago', cls = '') => `<span class="tm${cls ? ` ${cls}` : ''}" data-since="${Math.round(Number(since) || 0)}" data-mode="${mode}"></span>`;

// A run's length: its own text when it ended (it never changes), a live span while it runs.
export const runDur = r => (r.ended ? esc(duration(r.ended - r.started)) : rel(r.started, 'dur'));

// A total length over runs: fixed when none is still going, else a live span that counts the running ones on.
// base is the fixed part (ms), starts the start times of what is still going.
export const liveTotal = (base, starts) => (starts.length ? `<span class="tm" data-since="${Math.round(starts.reduce((a, b) => a + b, 0))}" data-mode="sum" data-base="${Math.round(base)}" data-n="${starts.length}"></span>` : esc(duration(base)));
