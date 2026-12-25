// The plan's hover: attachPlan is the one DOM part of the plan page (its data is web/model/plan.js, its markup web/views/plan.js).
import { on } from './core/dispatch.js';

// ---- Hover -----------------------------------------------------------------------------------------------

// Call once on the element that holds the plan (it can stay put while its HTML is replaced). Its listeners are the page dispatcher's hooks.
// Hovering or focusing a ticket lights its chain (what it waits on, and what waits on it) and dims the rest.
export function attachPlan(root) {
  if (!root || root.__planHover) return;
  root.__planHover = true;
  const clear = canvas => {
    canvas.classList.remove('pl-hl');
    canvas.querySelectorAll('.on').forEach(el => el.classList.remove('on'));
  };
  const light = (canvas, id) => {
    clear(canvas);
    const es = [...canvas.querySelectorAll('.pl-e')];
    const up = new Map(), down = new Map();
    for (const e of es) {
      const { from, to } = e.dataset;
      (up.get(to) ?? up.set(to, []).get(to)).push(from);
      (down.get(from) ?? down.set(from, []).get(from)).push(to);
    }
    const anc = new Set([id]), des = new Set([id]);
    for (const [m, set] of [[up, anc], [down, des]]) { const q = [id]; while (q.length) for (const n of m.get(q.pop()) ?? []) if (!set.has(n)) { set.add(n); q.push(n); } }
    const seen = new Set([...anc, ...des]);
    canvas.classList.add('pl-hl');
    canvas.querySelectorAll('.pl-n').forEach(n => n.classList.toggle('on', seen.has(n.dataset.id)));
    es.forEach(e => e.classList.toggle('on', (anc.has(e.dataset.from) && anc.has(e.dataset.to)) || (des.has(e.dataset.from) && des.has(e.dataset.to))));
  };
  const enter = e => { const n = e.target.closest?.('.pl-n'); const c = n?.closest('.pl-canvas'); if (n && c && n.dataset.id !== '__more') light(c, n.dataset.id); };
  const leave = e => { const c = e.target.closest?.('.pl-canvas'); if (c && !(e.relatedTarget?.closest?.('.pl-n'))) clear(c); };
  const inside = fn => e => { if (root.contains(e.target)) fn(e); };
  on('mouseover', inside(enter)); on('focusin', inside(enter));
  on('mouseout', inside(leave)); on('focusout', inside(leave));
}
