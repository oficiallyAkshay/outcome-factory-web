// The proof facts of a line card, in plain words, each once: how often it is checked, what it needs, since when it is good and when it
// is met if it stays good, the next check, and when the count started again and why. Every fact is the engine's (the proof's trigger and
// window, its `reason`, `next`, check-ins and edits); only words are made here, never a second schedule. A time is in the viewer's own
// zone (`zone` is for a test; none means the viewer's). A clock time of a trigger is the engine's UTC HH:MM.
import { esc } from '../ui/html.js';
const MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 }, DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const num = (n, u) => `${n} ${n === 1 ? u.replace(/s$/, '') : u}`;
const EVENT = { 'ticket-done': 'a ticket is done', 'pr-merged': 'a pull request merges', 'ci-finished': 'CI finishes', 'release-published': 'a release is published',
  'run-ended': 'a run ends', 'report-landed': 'a report lands', 'proof-met': 'the proof it waits for is met' };
export function factsOf(sp, c, state, now, zone, held) {
  const z = zone ? { timeZone: zone } : {}, time = t => new Date(t).toLocaleTimeString('en-US', { ...z, hour: 'numeric', minute: '2-digit' });
  const dayKey = t => new Date(t).toLocaleDateString('en-US', z), day = t => new Date(t).toLocaleDateString('en-US', { ...z, month: 'short', day: 'numeric' });
  const at = t => (dayKey(t) === dayKey(now) ? time(t) : `${day(t)}, ${time(t)}`);
  const t = sp.trigger, w = sp.window, rows = [];
  if (t?.type === 'event') {
    const x = c.next?.kind === 'event' && c.next.event === t.event ? c.next : null;
    rows.push(`Checked when ${t.event === 'proof-met' && x?.lineText ? `${x.lineText} is met` : EVENT[t.event] ?? `${t.event} comes`}`);
  } else if (t?.every) rows.push(`Checked every ${t.every === 1 ? t.unit.replace(/s$/, '') : num(t.every, t.unit)}`);
  else if (t?.at) {
    const [h, m] = t.at.split(':').map(Number), d = new Date(now), clock = time(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m));
    rows.push(t.day ? `Checked every ${t.day[0].toUpperCase()}${t.day.slice(1).toLowerCase()} at ${clock}` : `Checked once a day at ${clock}`);
  }
  if (state === 'met') return []; // a met proof shows only when it was met
  if (sp.window) rows.push(`Must hold for ${num(w.count, w.unit)}`);
  const m = sp.window && /^held since (\d{4}-\d\d-\d\d) (\d\d:\d\d)/.exec(c.reason ?? '');
  const since = held !== undefined ? held : m ? Date.parse(`${m[1]}T${m[2]}Z`) : null; // `held`: the card's one reading of it, null when out of date
  if (since != null && state !== 'not met') rows.push(`Good since ${at(since)}, met at ${at(since + w.count * (MS[w.unit] ?? 0))} if it stays good`);
  const n = c.next;
  if (n?.kind === 'running') rows.push('Checking now');
  else if (n?.kind === 'due' || ((n?.kind === 'clock' || n?.kind === 'daily') && n.at != null && n.at <= now)) rows.push('Next check is due now');
  else if ((n?.kind === 'clock' || n?.kind === 'daily') && n.at != null) rows.push(`Next check at ${at(n.at)}`);
  const sig = new Set(['target', 'window', 'trigger', 'source', 'readOn']), ed = (c.edits ?? []).filter(e => (e.changes ?? []).some(x => sig.has(x.field))).at(-1);
  if (ed && !(c.checkIns ?? []).some(x => x.made > ed.at && x.counts !== false && x.kind === 'value')) rows.push(`Count started again at ${at(ed.at)}: the proof was changed`);
  else if (state === 'not met' && sp.window) rows.push('Count started again: a reading missed the target');
  else if (/restart|again|unlock/i.test(c.reason ?? '')) rows.push(`Count started again: ${c.reason}`);
  return rows;
}
export const factsHtml = (sp, c, state, now, zone, held) => { const r = factsOf(sp, c, state, now, zone, held); return r.length ? `<span class="lc-sec lc-pf">${r.map(x => `<span class="lc-pr">${esc(x)}</span>`).join('')}</span>` : ''; };
