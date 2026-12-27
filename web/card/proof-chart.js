// The proof card's charts, drawn with Observable Plot (web/vendor/plot.js, the app's one chart library), loaded the first time a card
// needs it. card/view.js names the form and carries each reading with its own words (data-pc); this file only draws and picks:
//   line    a number against its limit over time (a dot a reading, the limit a dashed rule, a skipped or unread check on the floor)
//   count   a count on its way to its goal (a bar a reading, the goal a dashed rule, a dashed slot for each pass still needed)
//   passes  a run of passes in a row (a cell a reading, a dashed cell for each pass still needed)
//   yesno   yes or no checks (a cell a reading, the same way)
// Pointing at a reading, or the left and right arrow keys, marks it and writes its value, its time in Eastern, whether it passed,
// and the reason when it was skipped or unread, into the line under the chart. That line has a fixed height and sits in the card,
// so reading never moves the card, and the card's hover never sees it as a new target. The markup inside .pc-fb stays what a page
// without the library shows; one reading, none and a list the engine cut short each say so, never an empty chart.
const H = { line: 84, count: 76, passes: 44, yesno: 44 };
const SVG = 'http://www.w3.org/2000/svg';
let plot = null;
const lib = () => (plot ??= import('../vendor/plot.js'));
export const pcSpec = el => { try { return JSON.parse(el.dataset.pc); } catch { return null; } };

// Where each reading stands in the drawing (x, y in the svg's pixels), from the scales Plot made.
function spots(spec, svg) {
  const x = svg.scale('x'), y = svg.scale('y'), band = x.bandwidth ?? 0, line = spec.form === 'line';
  return spec.pts.map((p, i) => ({ cx: line ? x.apply(new Date(p.at)) : x.apply(i) + band / 2, cy: spec.form === 'passes' || spec.form === 'yesno' ? y.apply(0.5) : y.apply(p.v ?? spec.floor), w: band }));
}
// A skipped or an unread check is marked the same way in every chart: a hollow diamond (skipped) or a cross (unread), at the floor of
// a line or count chart and in the middle of a cell of the others.
const floorMark = (P, rows, y, c, size = 4.5) => [P.dot(rows.filter(d => d.kind === 'skip'), { x: d => d.x, y, r: size, symbol: 'diamond2', stroke: c.text, fill: 'none', strokeWidth: 1.8 }),
  P.text(rows.filter(d => d.kind === 'un'), { x: d => d.x, y, text: () => '?', fill: c.text, fontSize: 14, fontWeight: 700, stroke: c.bg, strokeWidth: 3, paintOrder: 'stroke' })];
// A missed reading keeps its value on the chart (above its dot or its cell) without hover, in the miss's own text colour.
const missWord = (P, rows, c, over) => P.text(rows, { ...over, textAnchor: over.textAnchor ?? 'middle', text: 'word', dy: over.dy ?? -10, fill: c.badText, fontSize: 11, fontWeight: 600, stroke: c.bg, strokeWidth: 4, paintOrder: 'stroke' });
function marks(P, spec, c, narrow = false) {
  const rows = spec.pts.map((p, i) => ({ ...p, i, t: new Date(p.at), x: spec.form === 'line' ? new Date(p.at) : i }));
  const fill = d => (d.kind === 'ok' ? c.pass : d.kind === 'no' ? c.bad : 'none');
  const floor = rows.filter(r => r.v == null && !(spec.form === 'passes' || spec.form === 'yesno'));
  if (spec.form === 'line') {
    const vals = rows.filter(r => r.v != null);
    return [
      P.lineY(vals, { x: 't', y: 'v', stroke: c.line, strokeWidth: 1.5 }),
      P.dot(vals, { x: 't', y: 'v', r: 4, fill, stroke: d => (d.manual ? c.text : fill(d)), strokeWidth: 1.5 }),
      P.ruleY([spec.goal], { stroke: c.acc, strokeDasharray: '4 3', strokeWidth: 1.5 }), // over the dots, so a reading on the limit never hides it
      P.text([spec.goal], { frameAnchor: 'right', y: spec.goal, dy: -7, text: () => `limit ${spec.limit}`, fill: c.acc, fontSize: 11, textAnchor: 'end' }),
      ...floorMark(P, floor, () => spec.floor, c),
      // the last reading's word sits on the side of its dot away from the limit line, so it never covers the line
      ...[[-10, r => r.v >= spec.goal], [14, r => r.v < spec.goal]].map(([dy, side]) => P.text(vals.slice(-1).filter(r => r.kind !== 'no' && side(r)), { x: 't', y: 'v', text: 'word', dy, fill: c.text, fontSize: 11, stroke: c.bg, strokeWidth: 4, paintOrder: 'stroke' })),
      missWord(P, vals.filter(r => r.kind === 'no'), c, { x: 't', y: 'v', dy: -15 })
    ];
  }
  const slots = Array.from({ length: spec.need }, (_, k) => ({ i: rows.length + k, k }));
  const ink = d => (d.kind === 'ok' ? c.passInk : d.kind === 'no' ? c.onBad : c.text);
  const base = [P.rect(slots, { x: 'i', y1: 0, y2: spec.form === 'count' ? spec.goal : 1, fill: 'none', stroke: c.line3, strokeDasharray: '3 2', rx: 3, insetLeft: 1, insetRight: 1 })];
  if (spec.form === 'count') return [...base, P.barY(rows.filter(r => r.v != null), { x: 'i', y: 'v', fill: c.pass, insetLeft: 1, insetRight: 1, rx: 3 }),
    P.ruleY([spec.goal], { stroke: c.acc, strokeDasharray: '4 3', strokeWidth: 1.5 }), P.text([spec.goal], { frameAnchor: 'right', y: spec.goal, dy: -7, text: () => `goal ${spec.limit}`, fill: c.acc, fontSize: 11, textAnchor: 'end' }),
    ...floorMark(P, floor, () => spec.floor, c), P.text(rows.filter(r => r.v != null), { x: 'i', y: 'v', text: 'word', dy: -7, fill: c.text, fontSize: 11, stroke: c.bg, strokeWidth: 4, paintOrder: 'stroke' })];
  const glyph = d => (d.kind === 'skip' ? '◇' : d.kind === 'un' ? '?' : d.kind === 'no' ? '✕' : narrow && d.word.length > 2 ? '✓' : d.word); // in a narrow cell a long word gives way to a mark; the reading line has the word
  return [...base, P.rect(rows, { x: 'i', y1: 0, y2: 1, fill: d => (d.kind === 'ok' ? c.pass : d.kind === 'no' ? c.bad : 'none'),
    stroke: d => (d.kind === 'skip' ? c.text : d.kind === 'un' ? c.muted : 'none'), strokeDasharray: d => (d.kind === 'un' ? '2 2' : null), strokeWidth: 1.5, insetLeft: 1, insetRight: 1, rx: 3 }),
    P.text(rows, { x: 'i', y: 0.5, text: glyph, fill: ink, fontSize: d => (d.kind === 'ok' ? 11 : 14), fontWeight: d => (d.kind === 'un' ? 700 : 400) }),
    missWord(P, rows.filter(r => r.kind === 'no'), c, { x: 'i', y: 1 })];
}
function shell(el, spec) {
  el.querySelector('.pc-draw').replaceChildren();
  const all = spec.pts.length + spec.need, note = !spec.pts.length ? 'No reading yet' : spec.pts.length === 1 ? 'One reading so far' : spec.cutSince ? `Earlier readings are not shown; held since ${spec.cutSince}` : '';
  return { all, note }; // the next check is told once, in the card's facts
}
function colours(el) {
  const g = n => getComputedStyle(el).getPropertyValue(n).trim() || 'currentColor';
  // A passed reading is the done ink on the card (light on dark), never the quiet fill of a done cell, which hardly shows on it.
  return { pass: g('--done-ink'), passInk: g('--done'), bad: g('--bad'), badText: g('--bad-text'), onBad: g('--bg'), acc: g('--acc'), text: g('--text'), line: g('--muted'), line3: g('--edge'), bg: g('--surf2'), muted: g('--muted') };
}
function render(P, el, spec) {
  const w = Math.floor(el.clientWidth) || 0, host = el.querySelector('.pc-draw'); if (!w) return null;
  const c = colours(el), { all, note } = shell(el, spec), vals = spec.pts.filter(p => p.v != null).map(p => p.v);
  // The scale fits the readings and the limit: a little room over the highest and, for the skipped and unread checks, under the lowest.
  const nums = [...vals, ...(spec.goal != null ? [spec.goal] : [])], hiV = Math.max(...nums, spec.form === 'line' ? -Infinity : 1), loV = spec.form === 'count' ? 0 : Math.min(...nums, hiV);
  const pad = (hiV - loV) * 0.22 || Math.abs(hiV) * 0.2 || 1, hasFloor = spec.pts.some(p => p.v == null), lo = spec.form === 'count' ? (hasFloor ? -hiV * 0.14 : 0) : loV - pad * (hasFloor ? 1.1 : 0.5), top = hiV + pad;
  spec.floor = lo + (top - lo) * 0.1;
  const t0 = spec.pts[0]?.at ?? spec.now, t1 = Math.max(spec.end ?? 0, spec.pts.at(-1)?.at ?? 0, t0 + 6e4);
  const svg = P.plot({
    width: w, height: H[spec.form], marginLeft: spec.form === 'line' ? 24 : 4, marginRight: spec.form === 'line' ? 24 : 4, marginTop: spec.form === 'count' ? 14 : 18, marginBottom: spec.form === 'line' ? 10 : 2, style: { background: 'transparent', overflow: 'visible', fontSize: '11px' },
    x: spec.form === 'line' ? { type: 'utc', domain: [new Date(t0), new Date(t1)], axis: null } : { type: 'band', domain: Array.from({ length: all }, (_, i) => i), axis: null, padding: 0.12 },
    y: spec.form === 'line' || spec.form === 'count' ? { domain: [lo, top], axis: null } : { domain: [0, 1], axis: null }, marks: marks(P, spec, c, spec.form !== 'line' && (w - 8) / all < 44)
  });
  svg.setAttribute('aria-hidden', 'true'); host.append(svg);
  if (note) { const n = document.createElement('span'); n.className = 'pc-note'; n.textContent = note; host.append(n); }
  return svg;
}
// The marked reading: a ring and a guide inside the drawing; its words in the line under it.
function mark(el, svg, spec, i) {
  svg.querySelector('.pc-sel')?.remove();
  const read = el.querySelector('.pc-read'), p = spec.pts[i];
  if (!p) { read.textContent = ''; read.classList.remove('on'); return; }
  const s = spots(spec, svg)[i], g = document.createElementNS(SVG, 'g'), h = parseFloat(svg.getAttribute('height')), y = svg.scale('y');
  const flat = spec.form === 'count' && p.v == null; // a count's skipped or unread check sits on the floor: its box is the mark's own
  const top = flat ? s.cy - 9 : y.apply(spec.form === 'count' ? p.v : 1), bot = flat ? s.cy + 9 : y.apply(0); // a count's bar runs from the floor to its own top, a cell fills its box
  g.setAttribute('class', `pc-sel ${p.kind}`);
  g.innerHTML = spec.form === 'line' ? `<line x1="${s.cx}" x2="${s.cx}" y1="${s.cy + 7}" y2="${h}"/><circle cx="${s.cx}" cy="${s.cy}" r="6.5"/>` : `<rect x="${s.cx - s.w / 2}" y="${top - 1.5}" width="${s.w}" height="${bot - top + 3}" rx="4"/>`;
  svg.append(g); read.textContent = p.say; read.classList.add('on');
}
function nearest(el, svg, spec, ev) {
  const r = svg.getBoundingClientRect(), x = ev.clientX - r.left, sp = spots(spec, svg);
  return sp.reduce((b, s, i) => (Math.abs(s.cx - x) < Math.abs(sp[b].cx - x) ? i : b), 0);
}
// Draw every proof chart under root that is not drawn yet (and again after a resize). `kept` is the box's own record of the marked
// reading (its time), so a redraw of the card keeps it.
export async function drawProofCharts(root = document) {
  const els = [...root.querySelectorAll('[data-pc]')].filter(e => e.dataset.pcw !== String(e.clientWidth) || !e.classList.contains('pc-on'));
  if (!els.length) return;
  const P = await lib(), box = root.closest?.('.oc-lt') ?? root;
  for (const el of els) {
    const spec = pcSpec(el); if (!spec || !el.isConnected) continue;
    let svg; try { svg = render(P, el, spec); } catch { continue; }
    if (!svg) continue;
    el.classList.add('pc-on'); el.dataset.pcw = String(el.clientWidth);
    const read = el.querySelector('.pc-read'); let at = spec.pts.findIndex(p => p.at === box._pcAt && box._pcAt != null); if (at < 0) at = null;
    const set = (i, keep) => { mark(el, svg, spec, i ?? at); if (keep && i != null) { at = i; box._pcAt = spec.pts[i]?.at ?? null; } };
    set(null); read.dataset.n = String(spec.pts.length);
    const host = el.querySelector('.pc-draw');
    host.onpointermove = ev => { if (spec.pts.length) set(nearest(el, svg, spec, ev)); };
    host.onpointerleave = () => set(null);
    host.onclick = ev => { if (spec.pts.length) set(nearest(el, svg, spec, ev), true); };
    el.onfocus = () => { if (spec.pts.length && at == null) set(spec.pts.length - 1, true); else set(null); };
    el.onkeydown = ev => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[ev.key], n = spec.pts.length; if (!n) return;
      let i = ev.key === 'Home' ? 0 : ev.key === 'End' ? n - 1 : step ? (at ?? (step > 0 ? -1 : n)) + step : null;
      if (i == null) return;
      ev.preventDefault(); ev.stopPropagation(); set(Math.max(0, Math.min(n - 1, i)), true);
    };
  }
}
