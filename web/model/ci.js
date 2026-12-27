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
