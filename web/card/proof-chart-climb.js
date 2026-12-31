// How a climb's line is scaled (web/card/proof-chart.js draws it), so its progress shows however far its goal is.

// The scale is even until the highest reading would sit under LIFT of the way to the goal (2 of 50 is a line on the floor). Then it
// bends just enough to hold that reading at LIFT: the goal stays at the top, zero at the bottom, and a higher reading is still higher.
const LIFT = .2;
export function climbScale(vals, goal) {
  const top = Math.max(...vals.map(p => +p.v));
  if (!(goal > 0) || !(top > 0) || top >= goal * LIFT || vals.some(p => +p.v < 0)) return {};
  return { type: 'pow', exponent: Math.log(LIFT) / Math.log(top / goal) };
}
// A count starts at nothing, so one that reads the same at every check is drawn up from zero, never as a flat line beside a number
// that is not zero. Not a measure (a time, a share, money, a size), which has no such start, and not a list with earlier readings cut.
const MEASURES = ['seconds', 'minutes', 'hours', 'days', 'percent', '%', 'dollars', 'bytes'];
export const risesFromZero = (c, vals) => vals.length > 1 && c.cutSince == null && !MEASURES.includes(c.unit ?? c.goal?.unit)
  && +vals[0].v > 0 && vals.every(p => +p.v === +vals[0].v);
