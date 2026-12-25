// Pace: the agent-hours of work added each hour against what the slots on now can finish each hour (the engine works the figure out, GET /api/throughput).
// The page only asks what the figure would be at another slot count. Pure: data in, data out.

// The capacity and the ratio as if `n` slots were on. p: the engine's pace { added, done, cells }. Nothing shows (null) with no runs in the window, no slots, or nothing done.
export function atSlots(p, n) {
  const capacity = p.cells > 0 && n > 0 ? p.done / p.cells * n : null;
  return { capacity, ratio: capacity ? p.added / capacity : null };
}
