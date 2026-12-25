// Runs in the browser, on a drawn Home: the faults of its rows. A stream's name shows in full, or is cut only past its own column;
// no chip or mark is cut inside (mid-word) or sticks out of its row; no two parts of a row overlap; nothing scrolls sideways.
const label = e => `${e.tagName.toLowerCase()}.${String(e.getAttribute('class') ?? '').trim().split(/\s+/)[0]}`;
const box = e => e.getBoundingClientRect();
const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
// The text of an element is cut when it is wider than its box (an ellipsis or a clip).
const cut = e => [e, ...e.querySelectorAll('*')].some(x => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflowX !== 'visible');
const PARTS = '.hgrip, .hstate, .hname, .hx-sign, .hx-room, .hx-idea, .ug-hchip, .hx-cells, .hx-wsteps, .hx-track, .hx-work';
const CHIPS = '.hx-sign, .hx-room, .hx-idea, .ug-hchip';

export function findFaults(root) {
  const out = [], vw = document.documentElement.clientWidth;
  for (const row of root.querySelectorAll('.hx-row[data-ws]')) {
    const id = row.dataset.ws, nm = row.querySelector('.hx-nm'), name = row.querySelector('.hname'), n = box(nm);
    // The name: in full, or cut only where its own cell ends: it takes all the room beside the marks on its line, and never under 14 characters' room.
    const natural = name.scrollWidth, shown = box(name).width, nb = box(name);
    const beside = [...nm.querySelectorAll(CHIPS)].filter(c => box(c).top < nb.bottom && box(c).width).reduce((w, c) => w + box(c).width + parseFloat(getComputedStyle(c).marginLeft), 0);
    if (shown + 1 < Math.min(natural, n.width - beside)) out.push(`${id}: the name shows ${Math.round(shown)} of ${natural} px, with ${Math.round(n.width - beside)} px free on its line`);
    if (shown + 1 < Math.min(natural, 96)) out.push(`${id}: the name shows only ${Math.round(shown)} px of ${natural}`);
    // Every chip and mark: whole, inside the name's cell, its words not cut.
    for (const c of nm.querySelectorAll(CHIPS)) {
      const b = box(c);
      if (b.left < n.left - 0.5 || b.right > n.right + 0.5) out.push(`${id}: ${label(c)} is cut by the name cell (${Math.round(b.right - n.right)} px past)`);
      if (cut(c)) out.push(`${id}: ${label(c)} is cut inside ("${c.textContent.trim()}")`);
    }
    // No two parts overlap.
    const parts = [...row.querySelectorAll(PARTS)].filter(e => box(e).width && !e.closest('.hx-track') || e.classList.contains('hx-track'));
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) if (!parts[i].contains(parts[j]) && !parts[j].contains(parts[i]) && overlap(box(parts[i]), box(parts[j]))) out.push(`${id}: ${label(parts[i])} overlaps ${label(parts[j])}`);
    // The row's own cells (name column, slots, buttons) stay inside the row.
    const r = box(row);
    for (const e of row.querySelectorAll('.hname, .hx-cells, .hx-wsteps, .hx-work')) if (box(e).right > r.right + 0.5) out.push(`${id}: ${label(e)} reaches past the row`);
  }
  // The urgent fixes row: its parts keep apart and inside it.
  for (const fx of root.querySelectorAll('.ug-fx')) {
    const ps = [...fx.children].filter(e => box(e).width);
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) if (overlap(box(ps[i]), box(ps[j]))) out.push(`urgent fix: ${label(ps[i])} overlaps ${label(ps[j])}`);
    if (box(fx).right > vw + 0.5) out.push('urgent fix: reaches past the window');
  }
  const wide = [...root.querySelectorAll('*')].filter(e => box(e).width && box(e).right > vw + 0.5 && !e.closest('.hx-track, .hx-tip, .hx-pan, .hbg')).map(label);
  if (wide.length) out.push(`reaches past the window: ${[...new Set(wide)].slice(0, 5).join(', ')}`);
  const home = root.querySelector('.wshome');
  if (home && home.scrollWidth > home.clientWidth + 1) out.push(`Home scrolls sideways (${home.scrollWidth} of ${home.clientWidth} px)`);
  if (document.scrollingElement.scrollWidth > vw + 1) out.push(`the page scrolls sideways (${document.scrollingElement.scrollWidth} of ${vw} px)`);
  return { rows: root.querySelectorAll('.hx-row[data-ws]').length, out };
}
