// The engine, tickets and agents write a moment in UTC ("2026-12-28 17:56 UTC", "17:56 UTC", "2026-12-28T17:56:03Z"). The page shows every
// one in the reader's own time zone: "Dec 28, 12:56 PM". This is the one place that turns it. The data keeps its UTC words (the models read
// them); only what is written to the page changes, and never what a person edits, a link, code or a data attribute. Pure.
const T = String.raw`(?:\d{4}-\d\d-\d\d(?:[T ]|,? at |, ))?(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?`;
const UTC = new RegExp(String.raw`(?<![\d:.-])${T}(?:(?: to | and |, | ?[-–] ?)${T})*(?: ?(?:UTC|GMT)\b(?![+-]\d)(?: on \d{4}-\d\d-\d\d)?|Z\b)`, 'g');
const ONE = /(?:(\d{4}-\d\d-\d\d)(?:[T ]|,? at |, ))?(\d\d):(\d\d)(?::\d\d(?:\.\d+)?)?/g;
const MAYBE = /\d ?(?:UTC|GMT)\b|\dZ\b/;

const dayOf = (at, now) => at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
const timeOf = at => at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\u202f/g, ' ');

export function localTimes(text, now = new Date()) {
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
export function localHtml(html, now = new Date()) {
  const s = String(html ?? '');
  if (!MAYBE.test(s)) return s;
  return s.replace(PART, (p, kept) => (kept || !MAYBE.test(p) ? p : p[0] === '<' ? p.replace(SAID, (_, k, v) => k + localTimes(v, now)) : localTimes(p, now)));
}
