// The engine, tickets and agents write a moment in UTC ("2026-12-28 17:56 UTC", "17:56 UTC", "2026-12-28T17:56:03Z"). The page shows every
// one in the reader's own time zone: "Dec 28, 12:56 PM". This is the one place that turns it. The data keeps its UTC words (the models read
// them); only what is written to the page changes, and never what a person edits, a link, code or a data attribute. A newer engine
// writes its own zone's time ("12:14 PM on 29 Dec"), which is shown as it is. engineTime() reads a time out of either form. Pure.
const T = String.raw`(?:\d{4}-\d\d-\d\d(?:[T ]|,? at |, ))?(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?`;
const UTC = new RegExp(String.raw`(?<![\d:.-])${T}(?:(?: to | and |, | ?[-–] ?)${T})*(?: ?(?:UTC|GMT)\b(?![+-]\d)(?: on \d{4}-\d\d-\d\d)?|Z\b)`, 'g');
const ONE = /(?:(\d{4}-\d\d-\d\d)(?:[T ]|,? at |, ))?(\d\d):(\d\d)(?::\d\d(?:\.\d+)?)?/g;
const MAYBE = /\d ?(?:UTC|GMT)\b|\dZ\b/;

const dayOf = (at, now) => at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
const timeOf = at => at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\u202f/g, ' ');

export function localTimes(text, now = new Date(Date.now())) {
  const s = String(text ?? '');
  if (!MAYBE.test(s)) return s;
  return s.replace(UTC, hit => {
    const after = / on (\d{4}-\d\d-\d\d)$/.exec(hit)?.[1] ?? null, body = after ? hit.slice(0, -14) : hit;
    let day = after ?? now.toISOString().slice(0, 10), first = null, bad = false;
    const out = body.replace(ONE, (_, d, h, m) => {
      day = d ?? day;
      const at = new Date(`${day}T${h}:${m}:00Z`);
      if (Number.isNaN(at.getTime())) { bad = true; return _; }
      first ??= at;
      return d ? `${dayOf(at, now)}, ${timeOf(at)}` : timeOf(at);
    }).replace(/ ?(?:UTC|GMT)$|Z$/, '');
    return bad ? hit : after ? `${out} on ${dayOf(first, now)}` : out;
  });
}

// The same for markup: its text and the words of a hover or a screen reader. A field's own text, code, and every other attribute stay as they are.
const PART = /<(textarea|code|script|style)\b[\s\S]*?<\/\1>|<[^>]*>|[^<]+/g;
const SAID = /(\s(?:title|aria-label|placeholder|data-all)=)("[^"]*"|'[^']*')/g;
export function localHtml(html, now = new Date(Date.now())) {
  const s = String(html ?? '');
  if (!MAYBE.test(s)) return s;
  return s.replace(PART, (p, kept) => (kept || !MAYBE.test(p) ? p : p[0] === '<' ? p.replace(SAID, (_, k, v) => k + localTimes(v, now)) : localTimes(p, now)));
}

// A moment the page words itself, in the reader's zone and the same style: "12:56 PM", with the day when it is not today.
export function localClock(ms, now = new Date(Date.now())) {
  const at = new Date(ms);
  return at.toDateString() === now.toDateString() ? timeOf(at) : `${dayOf(at, now)}, ${timeOf(at)}`;
}

// The time that follows `lead` (a regex source) in the engine's own words, in ms; null when there is none. For the sentences whose time
// no API field gives. Two forms, as an older engine may serve a newer page:
// - UTC: "2026-12-28 17:56" (with or without " UTC") or "17:56 UTC". With no day it is today's, or tomorrow's when over 12 hours past.
// - the engine's own zone: "12:14 PM", "12:14 PM on 29 Dec", "... on 2 Jan 2027". With no day it is today's (yesterday's when that is
//   over 23 hours ahead: written before midnight). With no year it is the year of `now`.
// The second form names no zone, so it is read in the reader's zone: right when the page runs in the engine's zone, and off by the
// difference between the two when it does not.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const OWN = String.raw`(\d{1,2}):(\d\d) ([AP])M(?: on (\d{1,2}) (${MONTHS.join('|')})(?: (\d{4}))?)?`;
const OLD = String.raw`(\d{4}-\d\d-\d\d) (\d\d:\d\d)|(\d\d:\d\d) UTC`;
export function engineTime(text, lead, now = Date.now()) {
  const m = new RegExp(`${lead}(?:${OWN}|${OLD})`).exec(String(text ?? ''));
  if (!m) return null;
  const [, hour, min, half, day, month, year, date, time, bare] = m;
  if (date) return Date.parse(`${date}T${time}Z`) || null;
  const at = new Date(now);
  if (bare) {
    at.setUTCHours(+bare.slice(0, 2), +bare.slice(3), 0, 0);
    return at - now < -12 * 36e5 ? +at + 864e5 : +at;
  }
  if (day) at.setFullYear(year ? +year : at.getFullYear(), MONTHS.indexOf(month), +day);
  at.setHours((+hour % 12) + (half === 'P' ? 12 : 0), +min, 0, 0);
  if (!day && at - now > 23 * 36e5) at.setDate(at.getDate() - 1);
  return +at;
}
