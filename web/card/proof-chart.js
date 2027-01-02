// The step panel's charts. chartHtml(chart, label) is the markup, with the chart itself in data-pc and no clock in it, so it stays the
// same from second to second; drawProofCharts(root) draws it, and the time axis ends at the moment it is drawn.
//   fall, climb, limit   one line over time against its goal, drawn by Observable Plot (web/vendor/plot.js), loaded on first need. It
//                        reads without a pointer: the scale starts at 0, 0 and the highest reading are named at the left, the goal
//                        is named on its own rule, and the end of each large move has a dot and its value. The newest check-in's
//                        named items, when it has them, are rows under the chart
//   streak, yesno        a cell an item (in the order the source names them, then one for each still needed) or a cell a reading
//   share, change        bars, one amount or before and now
//   list                 the named items; with none it is a line like the others, never invented names
// Pointing at a chart, or the left and right arrow keys, marks a reading; its words show under the chart and never cover it. A skipped
// or unread reading is marked as what it is, never as a value, and one reading or none draws no line. Red only where it failed: a
// reading of `kind` 'miss', a reading past a limit, a failed cell or item. Styles: web/proof-chart.css.
import { esc } from '../ui/html.js';
import { SPAN, etDay, etTime, amount, LINES, sorted, skipped, unread, valued, formOf, cellForm, failed, words, axis, noteHtml, TIP, notes, cellsOf, cellsHtml, shareHtml, changeHtml, listHtml, rowsHtml } from './proof-chart-parts.js';
import { clear, gapSigns, goalSpot } from './proof-chart-labels.js';
import { climbScale, risesFromZero } from './proof-chart-climb.js';

export const pcSpec = el => { try { return JSON.parse(el.dataset.pc); } catch { return null; } };
let plot = null;
const lib = () => (plot ??= import('../vendor/plot.js'));

// What stands in the host: all of it for cells, bars and the list; a room of the line's height for a line, drawn once the page knows its width.
// Nothing read yet: the chart's own frame, its goal on its rule and zero under it.
function emptyFrame(c) {
  const n = c.goal?.number ?? 0, yes = !c.goal?.unit, label = `Goal ${yes && n === 1 ? 'Yes' : amount(n, c.goal?.unit)}`;
  const rule = y => `<line x1="20" x2="100%" y1="${y}" y2="${y}" stroke="var(--edge)" stroke-width="1" shape-rendering="crispEdges"/>`;
  const word = (x, y, text, end) => `<text x="${x}" y="${y}" fill="var(--muted)" font-size="12"${end ? ' text-anchor="end"' : ''}>${esc(text)}</text>`;
  return `<span class="lx-ch"><svg class="lx-c" width="100%" height="96" role="img" aria-label="No reading yet. ${esc(label)}.">${n ? rule(20) : ''}${rule(80)}${word('100%', n ? 14 : 74, label, true)}${word(0, 84, '0')}</svg></span>${axis('Start', 'Now', ' style="padding-left:20px"')}`;
}
function inner(c) {
  const ps = sorted(c), form = formOf(c);
  const body = LINES.includes(form) ? (ps.some(valued) ? '<span class="pc-wait"></span>' : '') : cellForm(form) ? cellsHtml(c, ps)
    : form === 'share' ? shareHtml(c, ps) : form === 'change' ? changeHtml(c, ps) : listHtml(c);
  // No value read yet, whether never tried or only unread: the frame stays. Why it is unread is the panel's own note or alert.
  if (!c.items?.length && form !== 'list' && ps.every(p => unread(p))) return emptyFrame(c);
  const said = notes(c, ps, form);
  // Readings and nothing to draw (all skipped or unread): the newest says why.
  if (!body && form !== 'list' && ps.length && !said.some(s => s.startsWith('Newest'))) said.unshift(`Newest reading: ${words(c, ps.at(-1))}`);
  return `${body || (ps.length ? '' : '<span class="lx-none-yet">No reading yet</span>')}${LINES.includes(form) ? rowsHtml(c) : ''}${said.map(noteHtml).join('')}`;
}
export function chartHtml(chart, label = '') {
  if (!chart) return '';
  // A yes or no with one answer has no picture: the big answer says it.
  if (chart.form === 'yesno' && (chart.points?.length ?? 0) === 1 && !(chart.points ?? []).some(p => !valued(p))) return '';
  const form = formOf(chart), count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const n = form === 'streak' ? chart.items.length : chart.points?.length ?? 0;
  // A list is read as it stands (its names are its links); every other chart is read reading by reading.
  const keys = form !== 'list' && n > 0, rows = LINES.includes(form) && chart.items?.length;
  const name = [label, form === 'list' ? count(chart.items.length, 'item') : count(n, 'reading'), rows ? count(rows, 'item') : '', keys ? 'Use the left and right arrow keys to read each' : ''].filter(Boolean).join('. ');
  return `<span class="pc-host" data-own data-pc="${esc(JSON.stringify(chart))}" role="group" aria-label="${esc(name)}"${keys ? ' tabindex="0"' : ''}>${inner(chart)}</span>`;
}

// ---- the line ---------------------------------------------------------------------------------------------------------------
// The width of a label at 12 px, a little wide: digits are tabular, letters narrower.
const tw = s => Math.ceil([...String(s)].reduce((w, ch) => w + (/\d/.test(ch) ? 7.8 : ch === ' ' ? 3.5 : /[A-Z%$]/.test(ch) ? 10.5 : 6.2), 0));
const H = 134, TOP = 18, BOTTOM = 20, RIGHT = 8, MOVES = 5, SMALL = 10, UP = -11, DOWN = 12; // UP and DOWN: a value's place over a peak and under a bottom
// The ends of the moves worth a value: where the line turns or comes to rest (a peak or a bottom), largest move first, at most MOVES,
// never the newest reading (the big number says it) and never a move under SMALL px high, which nobody
// sees. The first reading is named too, unless it stands beside a value of the scale at the left (`near`), which says it already or
// would crowd it.
// `box` gives a label's rectangle; a label that would lie on one already taken is left out, so no two overlap.
function movesOf(real, py, near, box, taken) {
  const sg = Math.sign, ends = [], out = [];
  real.forEach((p, i) => {
    if (!i) return;
    const a = real[i - 1], b = real[i + 1];
    if (p.y !== a.y && (!b || b.y === p.y || sg(b.y - p.y) !== sg(p.y - a.y))) ends.push({ ...p, down: p.y < a.y, size: Math.abs(py(p.y) - py(ends.at(-1)?.y ?? real[0].y)) });
  });
  const add = m => { const r = box(m); if (r && clear(r, taken)) { taken.push(r); out.push({ ...m, ...r.at }); } };
  for (const e of [...ends].sort((a, b) => b.size - a.size)) if (out.length < MOVES && e.size >= SMALL && e.x !== real.at(-1).x) add(e);
  if (real.length > 1 && out.length < MOVES && !near(real[0])) add({ ...real[0], down: real[0].y < real[1].y });
  return out;
}
let uid = 0;
function line(P, el, c, now, W) {
  const form = formOf(c), ps = sorted(c), vals = ps.filter(valued), unit = c.goal?.unit;
  const g = c.goal?.number ?? (form === 'fall' ? 0 : null), over = /^>/.test(c.goal?.comparison ?? '');
  const label = g == null ? '' : `${form !== 'limit' ? 'Goal' : over ? 'Floor' : 'Limit'} ${amount(g, unit)}`;
  // The line holds its value up to now, but not over a newer reading that was skipped or unread; a limit ends at its last reading.
  const last = vals.at(-1), hold = form !== 'limit' && ps.at(-1) === last, end = Math.max(hold ? now : 0, ps.at(-1).t);
  // Readings sit by their place in the list, from the left edge at one fixed gap; the gap shrinks only when they no longer fit.
  const at = new Map(ps.map((p, i) => [p, i]));
  const pts = vals.map(p => ({ x: at.get(p), y: +p.v, miss: failed(p, form) }));
  // A climb far below its goal is lifted (climbScale), and a count that has not moved since its first reading rises from zero, one gap before it.
  const rise = form === 'climb' && risesFromZero(c, vals), bend = form === 'climb' ? climbScale(vals, g) : {};
  if (rise) pts.unshift({ x: -1, y: 0, miss: false });
  // The scale always starts at 0 (or lower, for a reading under 0), with room over the highest value for its label.
  const real = vals.map(p => ({ x: at.get(p), y: +p.v })), peak = Math.max(...real.map(p => p.y));
  const nums = [...real.map(p => p.y), ...(g == null ? [] : [g])], lo = Math.min(0, ...nums), top = Math.max(0, ...nums), hi = top > 0 ? top * 1.12 : lo < 0 ? -lo * .12 : 1;
  const py = y => TOP + (1 - ((y - lo) / (hi - lo)) ** (bend.exponent ?? 1)) * (H - TOP - BOTTOM);
  // The highest reading is named at the left unless it would lie on the 0 there.
  const ticks = Math.abs(py(peak) - py(0)) < 16 ? [0] : [0, peak], left = Math.max(...ticks.map(v => tw(amount(v, unit)))) + 8;
  const x0 = rise ? -1 : 0, x1 = Math.max(ps.length - 1, x0 + SPAN);
  const px = x => left + ((x - x0) / (x1 - x0)) * (W - left - RIGHT);
  // The signs of readings with no value, on the baseline.
  const skips = gapSigns(ps, skipped), unreads = gapSigns(ps, unread);
  const taken = [...skips, ...unreads].map(({ i }) => ({ x0: px(i) - 6, x1: px(i) + 6, y0: py(lo) - 8, y1: py(lo) + 8 }));
  // The goal is named on its own rule: by wish at the side where the line is farther from it, and on the side of the rule the line leaves free.
  const farStart = g != null && Math.abs(real[0].y - g) > Math.abs(+last.v - g), sideY = farStart ? real[0].y : +last.v, onlyAbove = g === 0 || g <= lo;
  const path = pts.map(p => ({ x: px(p.x), y: py(p.y) })), wish = { atStart: farStart, above: onlyAbove || sideY <= g, onlyAbove };
  const spot = g == null ? null : goalSpot({ ...wish, w: tw(label), y: py(g), left, right: W - RIGHT, base: py(0), taken, path });
  const { atStart, above } = spot ?? {};
  if (spot) taken.push(spot);
  // A value stands over a peak and under a bottom, and turns inward at an edge of the plot so it is never cut.
  const box = m => {
    const text = amount(m.y, unit), w = tw(text), x = px(m.x), y = py(m.y) + (m.down ? DOWN : UP);
    const anchor = x - w / 2 < left + 2 ? 'start' : x + w / 2 > W - RIGHT ? 'end' : 'middle', dx = anchor === 'start' ? 6 : anchor === 'end' ? -6 : 0;
    const a = anchor === 'start' ? x + dx : anchor === 'end' ? x + dx - w : x - w / 2;
    if (a < left) return null; // too wide for the plot: it would lie on the scale
    return { x0: a - 3, x1: a + w + 3, y0: y - 8, y1: y + 8, at: { text, anchor, dx } };
  };
  const dot = vals.length > 1 ? pts.at(-1) : { x: at.get(last), y: +last.v, miss: failed(last, form) };
  if (vals.length > 1) taken.push({ x0: px(dot.x) - 8, x1: px(dot.x) + 8, y0: py(dot.y) - 8, y1: py(dot.y) + 8 });
  const marks = movesOf(real, py, m => ticks.some(v => Math.abs(py(v) - py(m.y)) < 24), box, taken);
  const curve = 'monotone-x', stroke = { x: 'x', y: 'y', curve, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }, id = `pc${++uid}`;
  const halo = { stroke: 'var(--surf2)', strokeWidth: 4, fontSize: 12 };
  const svg = P.plot({ document: el.ownerDocument, width: W, height: H, marginTop: TOP, marginBottom: BOTTOM, marginLeft: left, marginRight: RIGHT,
    x: { axis: null, domain: [x0, x1], type: 'linear' }, y: { axis: null, domain: [lo, hi], ...bend },
    marks: [
      ...(vals.length > 1 ? [P.areaY(pts, { x: 'x', y1: lo, y2: 'y', curve, fill: `url(#${id}-fade)` })] : []),
      P.ruleY([0], { stroke: 'var(--edge)', strokeWidth: 1, shapeRendering: 'crispEdges', className: 'lx-zero' }),
      P.text(ticks, { y: d => d, frameAnchor: 'left', dx: -6, text: d => amount(d, unit), textAnchor: 'end', fill: 'var(--muted)', fontSize: 12, className: 'lx-tick' }),
      ...(g == null || g === 0 ? [] : [P.ruleY([g], { stroke: 'var(--edge)', strokeWidth: 1, shapeRendering: 'crispEdges', className: 'lx-rule' })]),
      ...(g == null ? [] : [P.text([g], { y: d => d, frameAnchor: atStart ? 'left' : 'right', dx: atStart ? 4 : -10, dy: above ? -9 : 10, text: () => label, textAnchor: atStart ? 'start' : 'end', fill: 'var(--muted)', ...halo, className: 'lx-goal' })]),
      ...(vals.length > 1 ? [P.lineY(pts, { ...stroke, stroke: 'var(--dim)', className: 'lx-line' })] : []),
      ...(vals.length > 1 && pts.some(p => p.miss) ? [P.lineY(pts, { ...stroke, stroke: 'var(--bad)', className: 'lx-red' })] : []),
      P.dot(skips, { x: 'i', y: () => lo, r: 3.5, symbol: 'diamond2', stroke: 'var(--muted)', fill: 'none', strokeWidth: 1.5 }),
      P.text(unreads, { x: 'i', y: () => lo, text: () => '?', fill: 'var(--muted)', fontSize: 12, fontWeight: 700 }),
      P.dot(marks, { x: 'x', y: 'y', r: 2.5, fill: 'var(--dim)', stroke: 'var(--surf2)', strokeWidth: 1.5, className: 'lx-move' }),
      P.dot([dot], { x: 'x', y: 'y', r: 4, fill: dot.miss ? 'var(--bad)' : 'var(--text)', stroke: 'var(--surf2)', strokeWidth: 2.5, className: 'lx-end' }),
      // Every value is drawn after every dot, so none lies under one.
      ...['start', 'middle', 'end'].flatMap(a => [true, false].map(down => [a, down, marks.filter(m => m.anchor === a && !!m.down === down)])).filter(x => x[2].length)
        .map(([a, down, ms]) => P.text(ms, { x: 'x', y: 'y', dx: ms[0].dx, dy: down ? DOWN : UP, text: 'text', textAnchor: a, fill: 'var(--text)', ...halo, className: 'lx-val' })),
    ] });
  const X = svg.scale('x'), Y = svg.scale('y');
  const hits = ps.map((p, i) => ({ x: +X.apply(i).toFixed(1), y: +Y.apply(valued(p) ? +p.v : lo).toFixed(1), say: words(c, p), miss: failed(p, form), gap: !valued(p) }));
  let defs = `<linearGradient id="${id}-fade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--dim)" stop-opacity=".16"/><stop offset="1" stop-color="var(--dim)" stop-opacity="0"/></linearGradient>`;
  // The failed part is the same line in red, cut to where it failed: past a limit, or while a failed reading was the newest.
  const red = svg.querySelector('.lx-red');
  if (red) {
    const gy = g == null ? 0 : Y.apply(g);
    const rects = form === 'limit' && g != null ? `<rect x="0" width="${W}" y="${over ? gy : 0}" height="${over ? H - gy : gy}"/>`
      : pts.flatMap((p, i) => (p.miss ? [`<rect x="${X.apply(p.x) - (i ? 0 : 2)}" width="${X.apply(pts[i + 1]?.x ?? p.x) - X.apply(p.x) + (i ? .5 : 2.5)}" y="0" height="${H}"/>`] : [])).join('');
    defs += `<clipPath id="${id}-cut">${rects}</clipPath>`; red.setAttribute('clip-path', `url(#${id}-cut)`);
  }
  svg.setAttribute('class', 'lx-c'); svg.setAttribute('role', 'img');
  const n = c.items?.length ?? 0, say = v => amount(v, unit);
  svg.setAttribute('aria-label', `${vals.length} check${vals.length === 1 ? '' : 's'}, from ${say(vals[0].v)} to ${say(last.v)}.${vals.length > 2 ? ` Highest ${say(peak)}.` : ''}${label ? ` ${label}.` : ''}${n ? ` ${n} named item${n === 1 ? '' : 's'} under the chart.` : ''}`);
  svg.querySelector('style')?.remove();
  // One reading is dated by itself, never by today.
  const t = etDay(ps[0].t) === etDay(end) ? etTime : etDay, one = ps.length === 1;
  el.innerHTML = `<span class="pc-plot lx-ch">${svg.outerHTML.replace('</svg>', `<defs>${defs}</defs></svg>`)}<i class="lx-cx"></i><i class="lx-cd"></i>${TIP}</span>`
    + axis(one ? '' : rise ? 'Start' : t(ps[0].t), one ? etDay(ps[0].t) : hold && end >= now - 6e4 ? 'Now' : t(ps.at(-1).t), ` style="padding-left:${left}px;padding-right:${W - px(ps.length - 1)}px"`)
    + rowsHtml(c) + notes(c, ps, form).map(noteHtml).join('');
  return hits;
}

// ---- reading ------------------------------------------------------------------------------------------------------------------
// The reading a key leads to: arrows step from the marked one, Home and End go to the two ends.
function keyed(ev, at, n) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[ev.key]; if (!n) return null;
  const i = ev.key === 'Home' ? 0 : ev.key === 'End' ? n - 1 : step ? (at ?? (step > 0 ? -1 : n)) + step : null;
  return i == null ? null : Math.max(0, Math.min(n - 1, i));
}
// hits: a reading's words and, where it has a place in the picture, that place (a point of the line, a cell).
function wire(el, hits, box) {
  const plotEl = el.querySelector('.pc-plot'), tip = el.querySelector('.lx-ct2');
  el.onfocus = el.onblur = el.onkeydown = null; if (!plotEl || !hits.length) return;
  const cells = [...plotEl.querySelectorAll('.lx-days i')], cx = plotEl.querySelector('.lx-cx'), cd = plotEl.querySelector('.lx-cd');
  const xOf = i => { const r = plotEl.getBoundingClientRect(); if (hits[i].x != null) return hits[i].x; const c = cells[i]?.getBoundingClientRect(); return c ? c.left + c.width / 2 - r.left : r.width / 2; };
  let at = hits.findIndex(h => h.key === box._pcAt && box._pcAt != null); if (at < 0) at = null;
  const set = (i, keep) => {
    const n = i ?? at, h = hits[n];
    plotEl.classList.toggle('on', !!h); cells.forEach((c, k) => c.classList.toggle('sel', k === n));
    tip.textContent = h?.say ?? '';
    if (!h) return;
    const x = xOf(n);
    if (cd && h.x != null) { cx.style.left = cd.style.left = `${x}px`; cd.style.top = `${h.y}px`; cd.classList.toggle('miss', !!h.miss); cd.classList.toggle('gap', !!h.gap); }
    tip.style.left = `${Math.max(0, Math.min(plotEl.clientWidth - tip.offsetWidth, x - tip.offsetWidth / 2))}px`;
    if (keep && i != null) { at = i; box._pcAt = h.key; }
  };
  const placed = hits.some(h => h.x != null) || cells.length === hits.length;
  const near = ev => {
    if (!placed) return newest;
    const x = ev.clientX - plotEl.getBoundingClientRect().left;
    return hits.reduce((b, _, i) => (Math.abs(xOf(i) - x) < Math.abs(xOf(b) - x) ? i : b), 0);
  };
  // A marked reading's words show while the chart is pointed at or holds the focus; after that they go, and focus brings them back.
  const rest = () => set(el.contains(el.ownerDocument.activeElement) ? null : -1);
  rest();
  plotEl.onpointermove = ev => set(near(ev));
  plotEl.onpointerleave = rest;
  plotEl.onclick = ev => set(near(ev), true);
  const newest = hits.findLastIndex(h => !h.future);
  el.onfocus = () => (at == null ? set(newest, true) : set(null));
  el.onblur = () => set(-1);
  el.onkeydown = ev => { const i = keyed(ev, at, hits.length); if (i == null) return; ev.preventDefault(); ev.stopPropagation(); set(i, true); };
}
// A chart is drawn once for its JSON and its width.
const done = new WeakMap();
const stale = el => { const d = done.get(el); return !d || d.json !== el.dataset.pc || d.width !== el.clientWidth; };
function draw(P, el, c, now, box) {
  const form = formOf(c), ps = sorted(c), width = el.clientWidth;
  let hits;
  if (LINES.includes(form) && ps.some(valued)) {
    if (!width) return; // a hidden pane: drawn when it is shown
    hits = line(P, el, c, now, width);
  } else {
    el.innerHTML = inner(c);
    hits = cellForm(form) ? cellsOf(c, ps).cells.map(x => ({ say: x.say, future: x.future })) : form === 'list' ? [] : ps.map(p => ({ say: words(c, p) }));
  }
  wire(el, hits.map((h, i) => ({ ...h, key: h.say })), box);
  el.classList.add('pc-on'); done.set(el, { json: el.dataset.pc, width });
}
// Draw every proof chart under root that is not drawn yet, or whose chart or width changed. `box` keeps the marked reading, so a
// redraw of the panel keeps it.
export async function drawProofCharts(root = document) {
  const all = [...root.querySelectorAll('[data-pc]')].map(el => ({ el, spec: pcSpec(el) })).filter(x => x.spec);
  const todo = all.filter(x => stale(x.el));
  if (!todo.length) return;
  const needs = x => LINES.includes(formOf(x.spec)) && (x.spec.points ?? []).some(valued);
  const P = todo.some(needs) ? await lib().catch(() => null) : null, box = root.closest?.('.oc-lt') ?? root, now = Date.now();
  for (const { el } of todo) {
    // Read again: a fuller read can change the chart while the library loads.
    const spec = pcSpec(el);
    if (!el.isConnected || !spec) continue;
    try {
      if (!spec.points?.length && !spec.items?.length) { el.innerHTML = inner(spec); el.classList.add('pc-on'); }
      else if (P || !needs({ spec })) draw(P, el, spec, now, box);
      else el.innerHTML = noteHtml(spec.points.length ? words(spec, sorted(spec).at(-1)) : 'No reading yet') + rowsHtml(spec) + (spec.items?.length && spec.itemsCut > 0 ? noteHtml(`${spec.itemsCut} more not shown`) : ''); // no library: the newest reading in words, and its named items
    } catch (err) { console.error('proof chart', err); }
  }
}
