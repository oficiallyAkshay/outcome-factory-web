// The soonest a line's proof can be met. Pure: data in, data out. Optimistic: the next check-in passes,
// an awaited event comes at once, and a proof that must hold for days starts to hold at its first check-in. So every time is "from",
// never a promise. A proof's own record says how long it takes (docs/api.md, `proof` and `mark`).
import { engineTime } from './local-time.js';

const MS = { minutes: 6e4, hours: 36e5, days: 864e5 }, H = 36e5, DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
// Hours to the next check-in: a clock counts from the last one; an event can come now.
function nextCheck(t, last, now) {
  if (t?.type !== 'clock') return 0;
  if ('every' in t) { const step = t.every * (MS[t.unit] ?? MS[`${t.unit}s`] ?? MS.days); return last ? Math.min(step, Math.max(0, last + step - now)) / H : 0; }
  const [h, m] = String(t.at ?? '0:0').split(':').map(Number), d = new Date(now), day = DAYS.indexOf(String(t.day ?? '').toLowerCase());
  d.setHours(h, m, 0, 0); while (d <= now || (day >= 0 && d.getDay() !== day)) d.setDate(d.getDate() + 1);
  return (d - now) / H;
}
// { at }: hours from now, for a proof that is already read. { after }: hours from the end of the line's tickets, for one that starts then.
// building: the outcome still has open tickets.
export function lineProof(l, now, building) {
  if (l.state === 'met' || l.mark?.state === 'met' || !l.proof) return { after: 0 }; // with no proof the review closes the line
  const hold = l.proof.window ? l.proof.window.count * MS[l.proof.window.unit] / H : 0;
  if (hold >= 24 * 365) return { after: 0 }; // it must hold a year or more: it never ends, so no plan waits for it, also once its hold runs
  const until = engineTime(l.mark?.reason, 'until ', now);
  if (until != null) return { at: Math.max(0, (until - now) / H) };
  return building && l.mark?.state !== 'waiting' ? { after: hold } : { at: nextCheck(l.proof.trigger, l.at, now) + hold };
}
