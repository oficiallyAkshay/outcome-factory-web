// What is left of the usage units and the API credit over the next days: the use ahead, each refill, and what expires. Pure: data in, data out.
// Every figure ahead is an estimate.
export const UNITS_PER_HOUR = 0.57; // usage units one agent-hour takes: the units used over the agent-hours run, over the same days
const HOUR = 36e5, DAY = 24;

// spans: [[start, end], …] in hours from now, one for each ticket the queue runs. A run draws on the account that refills soonest,
// so the least is lost at a refill. Answers { points: [[hour, left]], refills: [{ at, add, lost }], uses, out, unused, by } (out: the hour nothing is
// left, or null; unused: what is left on each account just before its next refill, added up, after the planned work; by: the hour of the last of those refills).
export function unitsAhead(units, spans = [], now = Date.now(), hours = 7 * DAY, perHour = UNITS_PER_HOUR) {
  const acc = (units?.accounts ?? []).filter(a => Number.isFinite(a.left)).map(a => ({ left: a.left, at: Number.isFinite(a.resetsAt) ? (a.resetsAt - now) / HOUR : Infinity }));
  if (!acc.length) return null;
  const sum = () => acc.reduce((n, a) => n + a.left, 0), points = [[0, sum()]], refills = [], first = new Set(), step = 1 / 6; // ten minutes: the line bends as slots fill and empty
  const load = new Float64Array(Math.ceil(hours / step)); // agent-hours run in each step
  for (const [a, b] of spans) for (let i = Math.floor(a / step); i < load.length && i * step < b; i++) load[i] += Math.max(0, Math.min(b, (i + 1) * step) - Math.max(a, i * step));
  let uses = 0, out = null, unused = 0, by = 0;
  for (let i = 0; i < load.length; i++) {
    const t = i * step;
    let need = load[i] * perHour;
    for (const a of [...acc].sort((x, y) => x.at - y.at)) { const take = Math.min(a.left, need); a.left -= take; need -= take; uses += take; }
    if (need > 1e-6 && out == null) out = t;
    points.push([t + step, sum()]);
    for (const a of acc) while (a.at <= t + step) { const lost = a.left, add = 100 - lost; if (!first.has(a)) { first.add(a); unused += lost; by = t + step; } a.left = 100; a.at += 7 * DAY; refills.push({ at: t + step, add, lost }); points.push([t + step, sum()]); }
  }
  return { points, refills, uses, out, unused, by, hours };
}

// The API credit. Each key gets a monthly grant; a grant lasts 33 days, so what is left of the old one expires 3 days after the new one lands.
export const GRANT_USD = 200, GRANT_LEAD_DAYS = 3, GRANT_DAYS = 33;
// Spend goes on at the pace since each key's last grant, on the grant that expires first. A grant day is a date: noon keeps it on that date.
// Answers { points: [[hour, left]], refills: [{ at, add }], expires: [{ at, lost }], day }.
export function creditAhead(credit, now = Date.now(), hours = 30 * DAY) {
  const keys = (credit?.keys ?? []).filter(k => Number.isFinite(k.usd) && Number.isFinite(k.nextAt));
  if (!keys.length) return null;
  const lots = [], due = []; let day = 0;
  for (const k of keys) {
    const next = (k.nextAt - now) / HOUR + 12, since = GRANT_DAYS - GRANT_LEAD_DAYS - next / DAY;
    day += Math.max(0, GRANT_USD - k.usd) / Math.max(1, since);
    lots.push({ left: k.usd, end: next + GRANT_LEAD_DAYS * DAY }); due.push(next);
  }
  const sum = () => lots.reduce((n, l) => n + l.left, 0), points = [[0, sum()]], refills = [], expires = [];
  for (let t = 1; t <= hours; t++) {
    let need = day / DAY;
    for (const l of lots.sort((a, b) => a.end - b.end)) { const take = Math.min(l.left, need); l.left -= take; need -= take; }
    points.push([t, sum()]);
    for (const l of lots) if (l.end <= t && l.end > t - 1) { if (l.left >= .5) expires.push({ at: t, lost: l.left }); l.left = 0; points.push([t, sum()]); }
    for (const d of due) if (d <= t && d > t - 1) { lots.push({ left: GRANT_USD, end: d + GRANT_DAYS * DAY }); refills.push({ at: t, add: GRANT_USD }); points.push([t, sum()]); }
  }
  return { points, refills, expires, day, hours };
}

// The plan's line with each refill (and each credit that expires) as a jump at its own hour. The engine sends a point every few hours, so the line between two of
// them would climb for hours before a refill that arrives at once. A plan that holds its jumps already comes back as it is.
export function stepped(plan) {
  const jumps = [...(plan.refills ?? []).map(r => [r.at, r.add]), ...(plan.expires ?? []).map(r => [r.at, -r.lost])].sort((a, b) => a[0] - b[0]), out = [], near = 1e-6;
  plan.points.forEach(([h1, v1], i) => {
    const [h0, v0] = plan.points[i - 1] ?? [h1, v1], mid = jumps.filter(([at]) => at > h0 + near && at < h1 - near);
    if (mid.length) {
      const rate = (v1 - v0 - mid.reduce((n, [, add]) => n + add, 0)) / (h1 - h0); let got = 0;
      for (const [at, add] of mid) { const v = v0 + got + rate * (at - h0); out.push([at, v], [at, v + add]); got += add; }
    }
    out.push([h1, v1]);
  });
  return out;
}
// What is left at hour h on a line of points: what the line shows there, so a hover never says another number. At a jump: the value after it.
export function leftAt(points, h) {
  let i = 0; while (i + 1 < points.length && points[i + 1][0] <= h + 1e-6) i++;
  const [h0, v0] = points[i], next = points[i + 1];
  return !next || h <= h0 ? v0 : v0 + (next[1] - v0) * (h - h0) / (next[0] - h0);
}

// The labels of the refills on the chart: each names the units that refill wipes unused. Refills too close to label apart are added into one label.
// refills: unitsAhead's, hours: the hours the chart spans, px: the width of the chart, ch: the width of one character. A label stands right of its line;
// one that would pass the right edge stands left of it. Answers [{ at, lost, add, left (true: stands left), text }], none overlapping.
export function refillLabels(refills, hours, px, ch = 7) {
  const text = g => `${Math.round(g.lost)} unused`, wide = g => (text(g).length * ch + 8) / px, X = g => g.at / hours;
  const box = g => { const w = wide(g), left = X(g) + w > 1; return [left ? X(g) - w : X(g), left ? X(g) : X(g) + w, left]; };
  const out = [];
  for (const r of refills.filter(r => r.at <= hours)) {
    out.push({ at: r.at, lost: r.lost, add: r.add });
    while (out.length > 1) { const a = out.at(-2), b = out.at(-1); if (box(a)[1] + 2 / px <= box(b)[0]) break; out.splice(-2, 2, { at: b.at, lost: a.lost + b.lost, add: a.add + b.add }); }
  }
  return out.map(g => ({ ...g, left: box(g)[2], text: text(g) }));
}
