// The newest `n` check-ins, oldest first. A manual one (Check now) answers a press and never counts, so at most MANUAL of them take a
// cell while a counted one waits for it: many presses never push the newest counted check-ins out of view.
const MANUAL = 3, uncounted = x => x.counts === false;
export function newest(all, n) {
  const man = all.filter(uncounted).length, keep = [];
  let m = Math.min(man, Math.max(MANUAL, n - (all.length - man))), c = n - m;
  for (let i = all.length - 1; i >= 0 && (m || c); i--) { const x = all[i]; if (uncounted(x) ? m > 0 : c > 0) { keep.unshift(x); if (uncounted(x)) m--; else c--; } }
  return keep;
}
