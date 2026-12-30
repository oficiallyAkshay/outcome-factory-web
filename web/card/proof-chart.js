// The step panel's charts. chartHtml(chart, label) is the markup, with the chart itself in data-pc and no clock in it, so it stays the
// same from second to second; drawProofCharts(root) draws it, and the time axis ends at the moment it is drawn.
//   fall, climb, limit   one line over time against its goal, drawn by Observable Plot (web/vendor/plot.js), loaded on first need
//   streak, yesno        a cell an item (in the order the source names them, then one for each still needed) or a cell a reading
//   share, change        bars, one amount or before and now
//   list                 the named items; with none it is a line like the others, never invented names
// Pointing at a chart, or the left and right arrow keys, marks a reading; its words show under the chart and never cover it. A skipped
// or unread reading is marked as what it is, never as a value, and one reading or none draws no line. Red only where it failed: a
// reading of `kind` 'miss' (never 'wait': work was on the way), a failed cell or item. Styles: web/proof-chart.css.
import { esc } from '../ui/html.js';
import { etDay, etTime, amount, LINES, sorted, skipped, unread, valued, formOf, cellForm, failed, words, axis, noteHtml, TIP, notes, cellsOf, cellsHtml, shareHtml, changeHtml, listHtml, climbScale, risesFromZero } from './proof-chart-parts.js';

export const pcSpec = el => { try { return JSON.parse(el.dataset.pc); } catch { return null; } };
let plot = null;
const lib = () => (plot ??= import('../vendor/plot.js'));

// What stands in the host: all of it for cells, bars and the list; a room of the line's height for a line, drawn once the page knows its width.
function inner(c) {
  const ps = sorted(c), form = formOf(c);
  const body = LINES.includes(form) ? (ps.some(valued) ? '<span class="pc-wait"></span>' : '') : cellForm(form) ? cellsHtml(c, ps)
    : form === 'share' ? shareHtml(c, ps) : form === 'change' ? changeHtml(c, ps) : listHtml(c);
  const said = notes(c, ps, form);
  // Readings and nothing to draw (all skipped or unread): the newest says why.
  if (!body && form !== 'list' && ps.length && !said.some(s => s.startsWith('Newest'))) said.unshift(`Newest reading: ${words(c, ps.at(-1))}`);
  return `${body || (ps.length ? '' : '<span class="lx-none-yet">No reading yet</span>')}${said.map(noteHtml).join('')}`;
}
export function chartHtml(chart, label = '') {
  if (!chart) return '';
  // A yes or no with one answer has no picture: the big answer says it.
  if (chart.form === 'yesno' && (chart.points?.length ?? 0) < 2 && !(chart.points ?? []).some(p => !valued(p))) return '';
  const form = formOf(chart), count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const n = form === 'streak' ? chart.items.length : chart.points?.length ?? 0;
  // A list is read as it stands (its names are its links); every other chart is read reading by reading.
  const keys = form !== 'list' && n > 0;
  const name = [label, form === 'list' ? count(chart.items.length, 'item') : count(n, 'reading'), keys ? 'Use the left and right arrow keys to read each' : ''].filter(Boolean).join('. ');
  return `<span class="pc-host" data-own data-pc="${esc(JSON.stringify(chart))}" role="group" aria-label="${esc(name)}"${keys ? ' tabindex="0"' : ''}>${inner(chart)}</span>`;
}

// ---- the line ---------------------------------------------------------------------------------------------------------------
const tw = s => Math.ceil(String(s).length * 6.6);
let uid = 0;
function line(P, el, c, now, W) {
  const form = formOf(c), ps = sorted(c), vals = ps.filter(valued);
  const g = c.goal?.number ?? (form === 'fall' ? 0 : null), over = /^>/.test(c.goal?.comparison ?? '');
  const label = g == null ? '' : `${form !== 'limit' ? 'Goal' : over ? 'Floor' : 'Limit'} ${amount(g, c.goal?.unit)}`;
  // The line holds its value up to now, but not over a newer reading that was skipped or unread; a limit ends at its last reading.
  const last = vals.at(-1), hold = form !== 'limit' && ps.at(-1) === last, end = Math.max(hold ? now : 0, ps.at(-1).t);
  const pts = vals.map(p => ({ x: p.t, y: +p.v, miss: failed(p, form) }));
  if (end > last.t && vals.length > 1 && hold) pts.push({ ...pts.at(-1), x: end });
  // A climb far below its goal is lifted (climbScale), and a count that has not moved since its first reading rises from zero.
  const rise = form === 'climb' && risesFromZero(c, vals);
  if (rise) pts.unshift({ x: vals[0].t - (end - vals[0].t) * .2, y: 0, miss: false });
  const nums = [...vals.map(p => +p.v), ...(g == null ? [] : [g])], min = Math.min(...nums), max = Math.max(...nums);
  const pad = (max - min || Math.abs(max) || 1) * .2;
  const [lo, hi] = form === 'limit' ? [min - pad, max + pad] : [Math.min(0, min), (max || 1) * (form === 'fall' ? 1.05 : 1.02)];
  const x0 = ps.length === 1 ? ps[0].t - 1 : rise ? Math.min(pts[0].x, ps[0].t) : ps[0].t, x1 = ps.length === 1 ? ps[0].t : Math.max(end, x0 + 1), right = label ? tw(label) + 12 : 6;
  const curve = 'monotone-x', stroke = { x: 'x', y: 'y', curve, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }, id = `pc${++uid}`;
  const dot = vals.length > 1 ? pts.at(-1) : { x: last.t, y: +last.v, miss: failed(last, form) };
  const svg = P.plot({ document: el.ownerDocument, width: W, height: 104, marginTop: 8, marginBottom: 8, marginLeft: 1, marginRight: right,
    x: { axis: null, domain: [x0, x1], type: 'linear' }, y: { axis: null, domain: [lo, hi], ...(form === 'climb' ? climbScale(vals, g) : {}) },
    marks: [
      ...(vals.length > 1 ? [P.areaY(pts, { x: 'x', y1: lo, y2: 'y', curve, fill: `url(#${id}-fade)` })] : []),
      ...(g == null ? [] : [P.ruleY([g], { stroke: 'var(--edge)', strokeWidth: 1, shapeRendering: 'crispEdges' }),
        P.text([g], { y: d => d, frameAnchor: 'right', dx: right, text: () => label, textAnchor: 'end', fill: 'var(--muted)', fontSize: 12 })]),
      ...(vals.length > 1 ? [P.lineY(pts, { ...stroke, stroke: 'var(--dim)', className: 'lx-line' })] : []),
      ...(vals.length > 1 && pts.some(p => p.miss) ? [P.lineY(pts, { ...stroke, stroke: 'var(--bad)', className: 'lx-red' })] : []),
      P.dot(ps.filter(skipped), { x: 't', y: () => lo, r: 3.5, symbol: 'diamond2', stroke: 'var(--muted)', fill: 'none', strokeWidth: 1.5 }),
      P.text(ps.filter(unread), { x: 't', y: () => lo, text: () => '?', fill: 'var(--muted)', fontSize: 12, fontWeight: 700 }),
      P.dot([dot], { x: 'x', y: 'y', r: 4, fill: dot.miss ? 'var(--bad)' : 'var(--text)', stroke: 'var(--surf2)', strokeWidth: 2.5, className: 'lx-end' }),
    ] });
  const X = svg.scale('x'), Y = svg.scale('y');
  const hits = ps.map(p => ({ x: +X.apply(p.t).toFixed(1), y: +Y.apply(valued(p) ? +p.v : lo).toFixed(1), say: words(c, p), miss: failed(p, form), gap: !valued(p) }));
  let defs = `<linearGradient id="${id}-fade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--dim)" stop-opacity=".16"/><stop offset="1" stop-color="var(--dim)" stop-opacity="0"/></linearGradient>`;
  // The failed part is the same line in red, cut to where it failed: past a limit, or while a failed reading was the newest.
  const red = svg.querySelector('.lx-red');
  if (red) {
    const gy = g == null ? 0 : Y.apply(g);
    const rects = form === 'limit' && g != null ? `<rect x="0" width="${W}" y="${over ? gy : 0}" height="${over ? 104 - gy : gy}"/>`
      : pts.flatMap((p, i) => (p.miss ? [`<rect x="${X.apply(p.x) - (i ? 0 : 2)}" width="${X.apply(pts[i + 1]?.x ?? p.x) - X.apply(p.x) + (i ? .5 : 2.5)}" y="0" height="104"/>`] : [])).join('');
    defs += `<clipPath id="${id}-cut">${rects}</clipPath>`; red.setAttribute('clip-path', `url(#${id}-cut)`);
  }
  svg.setAttribute('class', 'lx-c'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${vals.length} check${vals.length === 1 ? '' : 's'}, from ${vals[0].v} to ${last.v}.${label ? ` ${label}.` : ''}`);
  svg.querySelector('style')?.remove();
  // One reading is dated by itself, never by today.
  const t = etDay(ps[0].t) === etDay(end) ? etTime : etDay, one = ps.length === 1;
  el.innerHTML = `<span class="pc-plot lx-ch">${svg.outerHTML.replace('</svg>', `<defs>${defs}</defs></svg>`)}<i class="lx-cx"></i><i class="lx-cd"></i>${TIP}</span>`
    + axis(one ? '' : rise ? 'Start' : t(ps[0].t), one ? etDay(ps[0].t) : hold && end >= now - 6e4 ? 'Now' : t(end), ` style="padding-right:${right}px"`)
    + notes(c, ps, form).map(noteHtml).join('');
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
      if (P || !needs({ spec })) draw(P, el, spec, now, box);
      else el.innerHTML = noteHtml(spec.points.length ? words(spec, sorted(spec).at(-1)) : 'No reading yet'); // no library: the newest reading in words
    } catch (err) { console.error('proof chart', err); }
  }
}
