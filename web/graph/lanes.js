// The lane layers of the all-outcomes graph, drawn: the bands, the row heads with their slot cells, the pools.
// The plan they draw (rows, positions) is web/model/lanes.js.
import { cellHtml } from '../ui/cells.js';
import { esc } from '../ui/html.js';
import { GEO } from '../model/lanes.js';

const MAXC = 10;
// Slots as the rail's square cells: one in use is the running outline with its light, a free one an empty well; past ten the rest fold into +N.
export const slotCells = (used, slots) => (slots > 0 ? `<span class="cells lcells" role="img" aria-label="${esc(`${Math.min(used, slots)} of ${slots} slots in use`)}">${Array.from({ length: Math.min(slots, MAXC) }, (_, i) => cellHtml(i < used ? 'r' : 'n')).join('')}${slots > MAXC ? `<em>+${slots - MAXC}</em>` : ''}</span>` : ''); // a picture: the Runs page it once opened is dropped

// The layers behind the cards; positions come from paintLanes.
export function layersHtml(model) {
  const rows = model.rows.map((r, i) => `<div class="lband${i % 2 ? ' alt' : ''}" data-r="${i}"></div>
    <div class="lhead${i % 2 ? ' alt' : ''}" data-r="${i}"><b class="lid">${esc(r.id)}</b><span class="lv">${r.catchAll ? 'Everything else' : esc(r.values.join(', '))}</span>${slotCells(r.used, r.slots)}</div>`).join('');
  const pools = model.pools.length ? `<div class="lband pools${model.rows.length % 2 ? ' alt' : ''}"></div><div class="lhead pools${model.rows.length % 2 ? ' alt' : ''}"><b class="lid">Pools</b></div>${model.pools.map((p, i) => `<div class="lpool" data-p="${i}"><b class="lid">${esc(p.id)}</b><span class="lv">${esc(p.jobs.join(', '))}</span>${slotCells(p.used, p.slots)}</div>`).join('')}` : '';
  return `${rows}${pools}`;
}

// Set every layer and card to its place in the plan.
export function paintLanes(world, plan, els) {
  const { HEADW, COLW } = GEO;
  const set = (e, x, y, w, h) => { if (!e) return; e.style.left = `${x}px`; e.style.top = `${y}px`; if (w != null) e.style.width = `${w}px`; if (h != null) e.style.height = `${h}px`; };
  plan.rows.forEach((r, i) => { set(world.querySelector(`.lband[data-r="${i}"]`), 0, r.y, plan.width, r.h); set(world.querySelector(`.lhead[data-r="${i}"]`), 0, r.y, HEADW, r.h); });
  if (plan.pools) {
    set(world.querySelector('.lband.pools'), 0, plan.pools.y, plan.width, plan.pools.h); set(world.querySelector('.lhead.pools'), 0, plan.pools.y, HEADW, plan.pools.h);
    world.querySelectorAll('.lpool').forEach((e, i) => set(e, HEADW + i * COLW + GEO.PADX, plan.pools.y + 12, COLW - 2 * GEO.PADX, plan.pools.h - 24));
  }
  for (const [id, p] of plan.pos) set(els.get(id), p.x, p.y);
}
