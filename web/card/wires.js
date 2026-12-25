// The card's wait wires: a dashed wire from a blocker's cell to each cell that waits on it, ending in a bar at the waiting cell
// (the wire design). The card view writes only the list of ends (card/view.js wiresOf); this module reads the
// cells' boxes and draws the paths. wirePath and leadPath are pure; drawWires(root) is the page step, run after a draw and on hover.

const BAR = 4; // half the bar's length
const LEAD = 8; // a wait from off the card: a short lead into the cell
const r1 = n => Math.round(n * 10) / 10;
const bar = (x, y, across) => (across ? `M${r1(x - BAR)} ${y}H${r1(x + BAR)}` : `M${x} ${r1(y - BAR)}V${r1(y + BAR)}`);

// a, b: the blocker's and the waiting cell's boxes { l, t, r, b }, in the wire layer's own pixels. Returns { d, bar }: the wire and its end bar.
export function wirePath(a, b) {
  const ax = r1((a.l + a.r) / 2), ay = (a.t + a.b) / 2, bx = r1((b.l + b.r) / 2), by = (b.t + b.b) / 2;
  if (Math.abs(ay - by) < 3) {
    // One row. Side by side: straight across. Apart, or the blocker on the right: under the row, so it crosses no cell.
    if (b.l >= a.r && b.l - a.r <= 14) return { d: `M${r1(a.r)} ${r1(ay)}H${r1(b.l - 1)}`, bar: bar(r1(b.l - 1), r1(by), false) };
    const y = r1(Math.max(a.b, b.b) + 4);
    return { d: `M${ax} ${r1(a.b)}V${y}H${bx}V${r1(b.b + 1)}`, bar: bar(bx, r1(b.b + 1), true) };
  }
  // Two rows: out of the blocker toward the waiting row, across in the gap beside that row, then into the cell.
  const down = a.b <= b.t, y = r1(down ? b.t - 6 : b.b + 6), end = r1(down ? b.t - 1 : b.b + 1);
  return { d: `M${ax} ${r1(down ? a.b : a.t)}V${y}H${bx}V${end}`, bar: bar(bx, end, true) };
}
// A blocker that is not on this card (another outcome's ticket, or the hold of the outcome itself): a lead from above into the cell.
export function leadPath(b) {
  const x = r1((b.l + b.r) / 2), end = r1(b.t - 1);
  return { d: `M${x} ${r1(b.t - 1 - LEAD)}V${end}`, bar: bar(x, end, true) };
}
// The layer's markup from the ends and the boxes: box(key) -> { l, t, r, b } or null when that cell is not drawn.
export function wiresSvg(ends, box) {
  return ends.map(([from, to]) => {
    const b = box(to); if (!b) return '';
    const a = from == null ? null : box(from); if (from != null && !a) return '';
    const p = a ? wirePath(a, b) : leadPath(b), at = ` data-to="${esc(to)}"`;
    return `<path class="wr"${at} d="${p.d}"/><path class="br"${at} d="${p.bar}"/>`;
  }).join('');
}
const q = s => String(s).replace(/["\\]/g, '\\$&'); // a value inside a quoted attribute selector
const esc = s => String(s).replace(/[&"<>]/g, c => `&#${c.charCodeAt(0)};`);

// Hovering a held cell lights each cell it waits on (on this card and any other on the page; a folded one lights its +N cell) and its
// own wires. Called with null, it puts every light out.
export function lightBlockers(tk, doc = globalThis.document) {
  doc?.querySelectorAll?.('.blk-lit').forEach(n => n.classList.remove('blk-lit'));
  const ids = tk?.dataset?.waits?.split(' ').filter(Boolean) ?? [];
  if (!ids.length) return 0;
  let n = 0;
  for (const id of ids) for (const c of doc.querySelectorAll(`.oc-tk[data-tk="${q(id)}"]`)) { (c.parentElement?.closest('.oc-tk.more') ?? c).classList.add('blk-lit'); n++; }
  tk.closest('.oc-rows')?.querySelectorAll(`.oc-wires [data-to="${q(tk.dataset.tk)}"]`).forEach(w => w.classList.add('blk-lit'));
  return n;
}

// Draw every wire layer under root (a card, a pop, the page). A block that is not shown (a card's lines show only while it runs or on
// hover) is left as it is; the hover draws it again. The boxes are read in the layer's own pixels, so a zoomed graph draws them right.
export function drawWires(root) {
  for (const svg of root?.querySelectorAll?.('svg.oc-wires[data-wires]') ?? []) {
    const blk = svg.parentElement, o = svg.getBoundingClientRect(), w = blk?.offsetWidth;
    if (!w || !o.width) continue;
    let ends; try { ends = JSON.parse(svg.dataset.wires); } catch { continue; }
    const k = blk.getBoundingClientRect().width / w || 1, at = new Map();
    for (const e of blk.querySelectorAll('.tks > [data-tk], .tks > [data-more]')) {
      const key = e.dataset.tk ?? `+${e.dataset.more}`; if (at.has(key)) continue;
      const r = e.getBoundingClientRect(); at.set(key, { l: (r.left - o.left) / k, t: (r.top - o.top) / k, r: (r.right - o.left) / k, b: (r.bottom - o.top) / k });
    }
    const html = wiresSvg(ends, key => at.get(key) ?? null);
    if (svg._w !== html) { svg._w = html; svg.innerHTML = html; } // the page's serialisation differs from the string, so the last write is kept
  }
}
