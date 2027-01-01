// The number of jobs running now, for the timing rows (core/times.js). Home no longer reads the run list, so a count taken from the
// runs alone was 0 on a draw that started there, and the proof of 4 or more jobs missed those draws. The stats read holds the slots in use
// on every page; the bigger of the two counts is the one kept.
import { S } from './store.js';

export function jobsRunning(s = S) {
  const runs = (s.runs ?? []).filter(r => r.state === 'running').length;
  const used = Number(s.stats?.slots?.used);
  return Math.max(runs, Number.isFinite(used) && used > 0 ? used : 0);
}
