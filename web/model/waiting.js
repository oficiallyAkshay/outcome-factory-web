// A trial: what a proof line that is not met waits on. The rows come from waiting.json beside the page; the engine sends
// none yet, so with no such file nothing here shows.
let lines = null;
export const setWaiting = next => { lines = next ?? null; };
// A line the file does not name yet is still being written; with no file there is nothing to say.
export const waitingFor = (outcome, n) => (lines ? lines[`${outcome}:${n}`] ?? { pending: true, blocked: false, rows: [] } : null);

const UNIT = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };
// The first proof check at or after a time, by the proof's own frequency: stepped from the check the engine has set, else from the last one.
export function checkAfter(card, t) {
  const tr = card.spec?.trigger, every = (tr?.every ?? 0) * (UNIT[tr?.unit] ?? 0), last = card.checkIns?.at(-1)?.made;
  const set = card.next && card.next.kind !== 'running' && card.next.kind !== 'event' ? card.next.at : null;
  if (every && Number.isFinite(set)) return set + Math.max(0, Math.ceil((t - set) / every)) * every;
  return every && Number.isFinite(last) ? last + Math.max(1, Math.ceil((t - last) / every)) * every : null;
}
// When to look again: the first check after the last thing with a time. Null when nothing has one.
export function checkBack(card) {
  const w = card?.waiting, times = (w?.rows ?? []).map(r => r.expected).filter(Number.isFinite);
  // Nothing else to wait on: the outcome review is what is left, 10 minutes after the next check.
  if (w && !w.pending && !w.rows.length) { const at = checkAfter(card, Date.now()); return at ? { due: null, at: at + 600_000, exact: false } : null; }
  if (!times.length) return null;
  const due = Math.max(...times);
  return { due, at: checkAfter(card, due) ?? due, exact: w.rows.filter(r => r.expected === due).every(r => r.exact) };
}
