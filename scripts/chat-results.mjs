// The one chat result file: each case, each place it ran, and pass, fail or skipped, with the commit of both repositories.
// A skipped case is not a pass, and a case that passed only on a second try is a fail.
// outcomes: [{ key, place, attempts: ['pass'|'fail'|'skip', ...] }]; a case with no outcome for a place of its own is skipped there.
export function verdict(attempts = []) {
  if (!attempts.length || attempts.every(a => a === 'skip')) return 'skipped';
  return attempts.every(a => a === 'pass') ? 'pass' : 'fail';
}
export function buildResult({ cases, outcomes, commits }) {
  const rows = [];
  for (const c of cases) for (const place of c.places) {
    const o = outcomes.find(x => x.key === c.key && x.place === place);
    rows.push({ key: c.key, place, result: verdict(o?.attempts) });
  }
  const count = r => rows.filter(x => x.result === r).length;
  return { commits, pass: count('pass'), fail: count('fail'), skipped: count('skipped'), rows };
}
