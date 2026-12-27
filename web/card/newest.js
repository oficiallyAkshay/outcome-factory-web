// The newest `n` check-ins, oldest first. A manual one (Check now) answers a press and never counts, so at most MANUAL of them take a
// cell while a counted one waits for it: many presses never push the newest counted check-ins out of view.
const MANUAL = 3, uncounted = x => x.counts === false;
export function newest(all, n) {
  const man = all.filter(uncounted).length, keep = [];
  let m = Math.min(man, Math.max(MANUAL, n - (all.length - man))), c = n - m;
  for (let i = all.length - 1; i >= 0 && (m || c); i--) { const x = all[i]; if (uncounted(x) ? m > 0 : c > 0) { keep.unshift(x); if (uncounted(x)) m--; else c--; } }
  return keep;
}
// The end of the window the passes in a row must fill: from the held since (or the first pass of the run, or now) plus the window.
const MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };
export const windowEnd = (sp, xs, now, since, meets = () => false) => {
  let start = null;
  for (const x of xs.filter(x => x.kind === 'value' && typeof x.value === 'number' && x.counts !== false)) start = meets(sp.target, x.value) ? start ?? x.made : null;
  return (since ?? start ?? now) + sp.window.count * (MS[sp.window.unit] ?? 0);
};
