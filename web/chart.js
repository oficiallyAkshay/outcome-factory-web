// One chart kind: a watched line over time against its target. Drawn with Observable Plot (web/vendor/plot.js).
// Each element with data-chart='{"series":[{at,v}],"target":3.2,"unit":"%","tip":"…"}' gets a chart.
import * as Plot from './vendor/plot.js';
import { localTimes } from './model/local-time.js';

const tok = (n, d = 'currentColor') => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;
const fmtDate = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// A chart is drawn at the width of its box, so it is drawn again when the box changes width: else a chart drawn before the side pane narrowed stays shrunk, with all below it too high.
// A box that left the page is let go: the watcher holds every box it is given, with the drawing inside, until it is told to stop.
const box = globalThis.ResizeObserver && new ResizeObserver(all => {
  const gone = all.map(e => e.target).filter(el => !el.isConnected);
  for (const el of gone) box.unobserve(el);
  draw(all.map(e => e.target).filter(el => el.isConnected));
});

export function drawCharts(root = document) {
  const els = [...root.querySelectorAll('[data-chart]')];
  els.forEach(el => box?.observe(el));
  draw(els);
}

function draw(els) {
  for (const el of els) {
    if (el.dataset.drawn === String(el.clientWidth)) continue;
    let m;
    try { m = JSON.parse(el.dataset.chart); } catch { continue; }
    const data = (m.series ?? []).map(p => ({ d: new Date(p.at), v: Number(p.v) })).filter(p => Number.isFinite(p.v));
    if (data.length < 2 || !el.clientWidth) continue;
    const unit = m.unit ?? '';
    const vs = data.map(p => p.v).concat(m.target != null ? [m.target] : []);
    const pad = (Math.max(...vs) - Math.min(...vs)) * 0.25 || 1;
    const lo = Math.min(...vs) - pad, hi = Math.max(...vs) + pad * 0.6;
    const fmt = v => `${+v.toFixed(Math.abs(hi - lo) < 5 ? 1 : 0)}${unit}`;
    const last = data.at(-1);
    // The history takes the first third of the axis; the rest is room ahead, where the target line carries on. No point is invented there.
    const t0 = data[0].d.getTime(), span = Math.max(last.d.getTime() - t0, 6e4), end = new Date(t0 + span * 3);
    const text = tok('--text'), line = tok('--line'), line2 = tok('--line2'), win = tok('--win'), muted = tok('--muted'), faint = tok('--faint');
    const marks = [
      Plot.gridY({ stroke: line, strokeOpacity: 1, ticks: 3 }),
      Plot.areaY(data, { x: 'd', y1: lo, y2: 'v', curve: 'monotone-x', fill: text, fillOpacity: 0.05 }),
      Plot.lineY(data, { x: 'd', y: 'v', curve: 'monotone-x', stroke: text, strokeWidth: 1.6 }),
      Plot.dot([last], { x: 'd', y: 'v', r: 3.5, fill: text, stroke: win, strokeWidth: 2 }),
      Plot.ruleX([last], { x: 'd', stroke: line2 }),
      // hover: the nearest point and its value
      Plot.dot(data, Plot.pointerX({ x: 'd', y: 'v', r: 3, fill: text })),
      Plot.text(data, Plot.pointerX({ x: 'd', y: 'v', text: p => `${fmtDate(p.d)} · ${fmt(p.v)}`, dy: -12, fill: text, stroke: win, strokeWidth: 4, paintOrder: 'stroke' })),
    ];
    // The target is a dashed line on the scale; its value is already in the row above, so the chart does not say it again.
    if (m.target != null) marks.splice(1, 0, Plot.ruleY([m.target], { stroke: muted, strokeOpacity: 1, strokeDasharray: '3 4' }));
    const svg = Plot.plot({
      width: el.clientWidth, height: 156, marginLeft: 40, marginRight: 8, marginTop: 40, marginBottom: 22,
      style: { background: 'transparent', color: faint, fontSize: 'var(--t4)', fontFamily: 'inherit' },
      x: { type: 'utc', domain: [data[0].d, end], ticks: [data[0].d, data.at(-1).d, end], tickFormat: fmtDate, label: null, tickSize: 0 },
      y: { domain: [lo, hi], ticks: 3, tickFormat: fmt, label: null, tickSize: 0 },
      marks,
    });
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${fmt(last.v)} now${m.target != null ? `, target ${fmt(m.target)}` : ''}, ${data.length} readings since ${fmtDate(data[0].d)}`);
    el.replaceChildren(svg);
    if (m.tip) { const t = document.createElement('div'); t.className = 'tipbox'; t.innerHTML = '<span></span>'; t.firstChild.textContent = localTimes(m.tip); el.append(t); }
    el.dataset.drawn = String(el.clientWidth);
  }
}
