// Where the words and signs of a line chart stand (web/card/proof-chart.js draws them), so none lies on another.

export const clear = (r, taken) => taken.every(q => r.x0 >= q.x1 || r.x1 <= q.x0 || r.y0 >= q.y1 || r.y1 <= q.y0);

// Readings with no value, one after another, share one sign in the middle of their stretch: thirteen unread checks are one question
// mark, never thirteen on top of each other. Each still says its own words when it is pointed at. -> [{ i }], i a place in the list.
export function gapSigns(ps, is) {
  const runs = [];
  ps.forEach((p, i) => { if (!is(p)) return; const r = runs.at(-1); if (r?.to === i - 1) r.to = i; else runs.push({ from: i, to: i }); });
  return runs.map(r => ({ i: (r.from + r.to) / 2 }));
}

// Does the line through `path` (points in px, left to right) pass through the rectangle?
const crossed = (r, path) => path.slice(1).some((b, k) => {
  const a = path[k], from = Math.max(a.x, r.x0), to = Math.min(b.x, r.x1);
  if (from > to) return false;
  const y = x => (b.x === a.x ? a.y : a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y)), ys = [y(from), y(to)];
  return Math.max(...ys) > r.y0 && Math.min(...ys) < r.y1;
});
// The goal's name stands on its rule at the first place that is free: `atStart` and `above` are the wish, then the other side of the
// rule, then the other end. It never stands across the baseline. With no free place it keeps the wish.
export function goalSpot({ atStart, above, onlyAbove, w, y, left, right, base, taken, path }) {
  const at = (s, a) => { const x = s ? left + 4 : right - 10 - w, m = y + (a ? -9 : 10); return { atStart: s, above: a, x0: x - 4, x1: x + w + 4, y0: m - 8, y1: m + 8 }; };
  const spots = [at(atStart, above), at(atStart, !above), at(!atStart, above), at(!atStart, !above)].filter(r => r.above || !onlyAbove);
  return spots.find(r => (r.above || y > base || r.y1 <= base + 1) && clear(r, taken) && !crossed(r, path)) ?? spots[0];
}
