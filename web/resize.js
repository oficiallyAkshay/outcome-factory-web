// A pane that opens at the right (the outcome pane and the ticket sheet on the graph, the ticket sheet beside a
// table) is resizable: drag its left edge; a double click on the edge puts the width back. The width is kept per
// kind of pane in browser storage (core/persist.js) as a share of the window, and set as a CSS variable on the root
// that the browser works out against the window: a redraw keeps it, and a resized window keeps the pane's share.
export const PANES = [['.gside.q', '--w-gside-q'], ['.gside', '--w-gside'], ['.gsheet', '--w-gsheet'], ['.split > .sheet', '--w-sheet']];
import { KEYS, getJson, setJson } from './core/persist.js';
import { on } from './core/dispatch.js';
// MIN: the narrowest a pane gets. ROOM: what is always left of the window for the content behind (ROOM wins over MIN).
const EDGE = 7, MIN = 300, ROOM = 120;
export const clampW = (w, vw) => Math.round(Math.min(Math.max(MIN, w), vw - ROOM));
// A kept width is a share of the window (0 to 1). A width kept as pixels before (over 1) becomes a share of this window.
export const shareOf = (w, vw) => { const n = Number(w); if (!(n > 0) || !(vw > 0)) return null; return Math.round(Math.min(1, n > 1 ? n / vw : n) * 1e4) / 1e4; };
// The width a share gives in a window of vw pixels: what paneCss works out to there.
export const widthAt = (share, vw) => clampW(share * vw, vw);
export const paneCss = share => `min(max(${MIN}px, ${+(share * 100).toFixed(2)}vw), calc(100vw - ${ROOM}px))`;
const saved = () => getJson(KEYS.paneW, {});
const put = (v, s) => { const all = saved(); if (s == null) delete all[v]; else all[v] = s; setJson(KEYS.paneW, all); };
const apply = (v, s) => s == null ? document.documentElement.style.removeProperty(v) : document.documentElement.style.setProperty(v, paneCss(s));
const hit = e => { for (const [sel, v] of PANES) { const p = e.target.closest?.(sel); if (p) { const r = p.getBoundingClientRect(); if (e.clientX - r.left <= EDGE && e.clientX >= r.left - 2) return { p, v, r }; } } return null; };
export function initResize() {
  const kept = saved(), shares = {};
  for (const [v, w] of Object.entries(kept)) { const s = shareOf(w, innerWidth); if (s != null) shares[v] = s; }
  if (JSON.stringify(shares) !== JSON.stringify(kept)) setJson(KEYS.paneW, shares); // pixels from before become shares, once
  for (const [v, s] of Object.entries(shares)) apply(v, s);
  let drag = null, hot = null;
  const mark = h => { if (hot && hot !== h?.p) hot.classList.remove('rz-hot'); hot = h?.p ?? null; hot?.classList.add('rz-hot'); document.documentElement.classList.toggle('rz-edge', !!h); };
  on('pointermove', e => {
    if (drag) { drag.s = shareOf(clampW(drag.right - e.clientX, innerWidth), innerWidth); apply(drag.v, drag.s); e.preventDefault(); return; }
    mark(hit(e));
  });
  on('pointerdown', e => {
    const h = hit(e); if (!h || e.button !== 0) return;
    drag = { v: h.v, right: h.r.right, s: shareOf(h.r.width, innerWidth) }; document.documentElement.classList.add('rz-drag'); e.preventDefault(); e.stopPropagation();
  }, { capture: true });
  on('pointerup', () => { if (!drag) return; if (drag.s != null) put(drag.v, drag.s); drag = null; document.documentElement.classList.remove('rz-drag'); });
  on('dblclick', e => { const h = hit(e); if (!h) return; apply(h.v, null); put(h.v, null); e.preventDefault(); e.stopPropagation(); }, { capture: true });
}
