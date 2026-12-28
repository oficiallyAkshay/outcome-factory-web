// A pull request's checks as GitHub reports them, read by the engine (GET /api/tickets/:id/ci). Pure.
// States: pass, skipped, fail, cancelled, run, queued, unknown, none; a merged or closed pull request is merged or closed.
export function checkState(c) {
  const st = String(c?.status ?? '').toLowerCase(), cn = String(c?.conclusion ?? '').toLowerCase();
  if (['failure', 'timed_out', 'error', 'action_required', 'startup_failure', 'stale'].includes(cn)) return 'fail';
  if (cn === 'cancelled') return 'cancelled';
  if (['success', 'neutral'].includes(cn)) return 'pass';
  if (cn === 'skipped') return 'skipped';
  if (st === 'in_progress' || ['pending', 'expected'].includes(cn)) return 'run';
  if (['queued', 'waiting', 'pending', 'requested'].includes(st)) return 'queued';
  return 'unknown';
}
export function ciState(ci) {
  const s = String(ci?.state ?? '').toLowerCase();
  if (s === 'merged' || s === 'closed') return s;
  const ks = (ci?.checks ?? []).map(checkState);
  if (!ks.length) return 'none';
  for (const k of ['fail', 'cancelled', 'run', 'queued', 'unknown']) if (ks.includes(k)) return k;
  return ks.every(k => k === 'skipped') ? 'skipped' : 'pass';
}

// What a ticket's hover says about its pull request: its name as repository#number, its address, the word for its wait, each check that is
// not fine (failed first, then running, then queued) and how many passed. Null when there is no open pull request, or the read is stale.
// When a check began and ended, for an engine that sends them (`started`, `completed`); without them a row says its state alone.
const ms = v => { const t = Date.parse(v ?? ''); return t > 0 ? t : null; }; // GitHub writes year 1 for a check that has not begun
const OPEN = ['fail', 'cancelled', 'run', 'queued', 'unknown'], MAX = 4;
export function prFacts(ci) {
  const k = ciState(ci);
  if (!ci?.pr || ci.stale || k === 'merged' || k === 'closed') return null;
  const all = (ci.checks ?? []).map(c => ({ name: String(c.name ?? 'Check'), s: checkState(c), from: ms(c.started), to: ms(c.completed) }));
  const open = all.filter(c => OPEN.includes(c.s)).sort((a, b) => OPEN.indexOf(a.s) - OPEN.indexOf(b.s));
  const conflict = String(ci.merge ?? '').toUpperCase() === 'DIRTY';
  return { name: `${/^https:\/\/[^/]+\/[^/]+\/([^/]+)\/pull\//.exec(ci.url ?? '')?.[1] ?? ''}#${ci.pr}`, url: ci.url ?? null, conflict,
    state: conflict ? 'conflict' : k, rows: open.slice(0, MAX), more: Math.max(0, open.length - MAX), moreIs: open[MAX]?.s ?? null, passed: all.filter(c => c.s === 'pass').length };
}
