// Words and times the page says, from data: plural words, capitals, clock and day words, how long ago, how long, a stage
// or a run in one word. Pure: no DOM, no clock (the time comes in as `now`).
import { cellWord, cellOf } from './cells.js';

// The names the owner gave the work streams (GET /api/lanes `name`), by id. ctl/load.js sets them on every read of the lanes.
let given = new Map();
export const nameStreams = lanes => { given = new Map((lanes ?? []).filter(l => l.name).map(l => [l.id, l.name])); };
// A work stream's name: the one the owner gave it, else one made from its id ("open-source" becomes "Open Source").
export const wsName = id => given.get(id) ?? String(id ?? '').split(/[-_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

// "1 answer", "2 answers"; give the plural when it is not just an s ("1 reply", "2 replies").
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Upper-case the first letter; null and undefined become an empty string.
export const cap = s => String(s ?? '').charAt(0).toUpperCase() + String(s ?? '').slice(1);

// "3:05 PM" in the reader's own clock.
export const clock = at => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export const DAY = 864e5;

// A fixed date, short: "Dec 17".
export const shortDay = at => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// A day heading for a feed: Today, Yesterday, or "Monday, Dec 7".
export function dayLabel(at, now) {
  const a = new Date(at), b = new Date(now);
  const key = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  if (key(a) === key(b)) return 'Today';
  if (key(a) === key(new Date(now - DAY))) return 'Yesterday';
  return a.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

// A short axis label for a plan chart: "Mon 7".
// A day written YYYY-MM-DD, as people read it: Dec 10, 2026. Anything else stays as it came.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dateWord = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? '')); return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}, ${m[1]}` : String(s ?? ''); };
export const weekdayDay = at => { const d = new Date(at); return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getDate()}`; };

// "Just now", "5 min ago", "3 h ago", "2 days ago": the 'ago' form of duration().
export const ago = ms => duration(ms, 'ago');

// The one duration formatter. The form picks the words; the number is the same milliseconds in every form.
//   clock: "40 s", "12 min", "1 h 5 min"     days: "9 days 4 h", "2 days", "5 h 10 min"
//   short: "41s", "32m", "3h", "2d"          hours: "40 min", "3 h" (rounded; for sums of agent hours), tenths: "2.5 h"
//   ago: "Just now", "5 min ago", "2 days ago"   timer: "1:05", "1:02:09"   left: "Under a minute", "About 5 h", "About 2 days"
// A length that is not a number gives "–" ("" in the days form, so a caller can leave it out).
export function duration(ms, form = 'clock') {
  const bad = !Number.isFinite(ms) || ms < 0;
  if (form === 'timer') { const sec = Math.max(0, Math.round(ms / 1000)), h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, r = sec % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`; }
  if (form === 'left') {
    if (!Number.isFinite(ms) || ms <= 0) return 'Under a minute';
    const h = ms / 36e5;
    if (h < 1) return `About ${Math.max(1, Math.round(ms / 6e4))} min`;
    if (h < 20) return `About ${Math.round(h)} h`;
    return `About ${plural(Math.round(h / 24) || 1, 'day')}`;
  }
  if (form === 'ago') {
    if (bad) return '–';
    const s = Math.round(ms / 1000);
    if (s < 45) return 'Just now';
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 36 ? `${h} h ago` : `${plural(Math.round(h / 24), 'day')} ago`;
  }
  if (form === 'tenths') return bad ? '–' : `${(ms / 36e5).toFixed(1)} h`;
  if (form === 'short') { const s = Math.max(0, Math.round(ms / 1000)), m = Math.round(s / 60); return s < 60 ? `${s}s` : m <= 90 ? `${m}m` : m < 2880 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; }
  if (form === 'days') {
    if (bad) return '';
    const min = Math.round(ms / 6e4), h = Math.floor(min / 60), d = Math.floor(h / 24);
    if (d) return `${plural(d, 'day')}${h % 24 ? ` ${h % 24} h` : ''}`;
    return h ? `${h} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`;
  }
  if (bad) return '–';
  if (form === 'hours') return ms < 59.5 * 6e4 ? `${Math.round(ms / 6e4)} min` : `${Math.round(ms / 36e5)} h`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

// A running cell's timer: "1:05", "1:02:09".
export const counter = ms => duration(ms, 'timer');

// A clock time for a moment: "4:30 PM" the same day as now, "Thu 2 PM" on another day. In the reader's own zone.
export function doneAbout(t, now) {
  const time = new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(':00 ', ' ');
  const day = d => new Date(d).toLocaleDateString('en-US');
  return day(t) === day(now) ? time : `${new Date(t).toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
}

// A bare time today, "Yesterday 3:05 PM", or the weekday: "Mon 3:05 PM".
export const when = (at, now) => { const d = dayLabel(at, now); return d === 'Today' ? clock(at) : `${d === 'Yesterday' ? 'Yesterday' : d.split(',')[0].slice(0, 3)} ${clock(at)}`; };

// The greeting: the part of the day on the reader's own clock.
export const greeting = now => {
  const h = new Date(now).getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

// How long is left: "About 5 h".
export const eta = ms => duration(ms, 'left');

// A ticket's stage and a run's state in the one word the page uses for each.
// Titles that share a long start or end say it once: the shared words go, the rest stays. Only for three titles or more, only on whole words, and never so far that a title goes empty.
export function trimShared(titles) {
  const ts = titles.map(t => String(t ?? ''));
  if (ts.length < 3) return ts;
  const words = ts.map(t => t.split(/(\s+)/));
  const cut = (pick, n) => { let k = 0; for (;;) { const w = words.map(x => pick(x, k)); if (w.some(v => v == null) || new Set(w).size > 1) return k; if (++k >= n) return k; } };
  const min = Math.min(...words.map(w => w.length));
  let head = cut((x, k) => x[k], min - 1), tail = cut((x, k) => x[x.length - 1 - k], min - 1 - head);
  const len = (a, b) => ts[0].split(/(\s+)/).slice(a, b).join('').trim().length;
  if (len(0, head) < 8) head = 0;
  if (len(words[0].length - tail) < 8) tail = 0;
  return words.map((w, i) => { const s = w.slice(head, w.length - tail).join('').trim().replace(/^[\s:·—–-]+|[\s:·—–-]+$/g, ''); return s || ts[i]; });
}

// A ticket's stage in words: the word of the cell it draws as (CELL_WORD), so no surface says the same state two ways. A cancelled ticket has no cell.
export const stageWord = s => s === 'cancelled' ? 'Cancelled' : s ? cellWord(cellOf({ stage: s })) : 'Unknown';

// A measured number is cut to three figures (158.754989 is 159); one with two decimals or fewer stays as it was written, so a goal of
// 99.95 is never 100. `briefText` does it to a value that is text: a number, alone or with its unit ("7.780043 h").
export const brief = v => (typeof v !== 'number' || Number(v.toFixed(2)) === v ? v : Math.abs(v) >= 1000 ? Math.round(v) : Number(v.toPrecision(3)));
export const briefText = s => (s == null ? s : String(s).replace(/^-?\d+\.\d{3,}(?=$|\s|%)/, n => brief(Number(n))));
