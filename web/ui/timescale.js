// Zoom and pan for a time line, left and right only. The view is { z, x }: how many times wider than its box the line is drawn, and how
// much of it is off the left edge, in box widths. It lives in two CSS variables on the page's root, so a move needs no redraw and a redraw
// keeps the place. The line is .hx-pan inside a clipped .hx-track; .hx-when in the grid knows the hours it spans.
const LEAST = 6; // hours: the closest view
export const view = { z: 1, x: 0 };
export const clampView = (z, x, span) => { const k = Math.min(Math.max(1, span / LEAST), Math.max(1, z)); return { z: k, x: Math.min(k - 1, Math.max(0, x)) }; };
// Zoom by f and keep the hour under p (0 to 1 across the box) where it is.
export const zoomView = (v, f, p, span) => { const { z } = clampView(v.z * f, 0, span); return clampView(z, (v.x + p) / v.z * z - p, span); };

export function attachTimescale(doc, redraw) {
  const root = doc.documentElement, line = () => doc.querySelector('.hx-grid .hx-when'); // the page's line of reading times has the class too
  let timer = null, drag = null, dragged = false, pinch = 1;
  const show = v => {
    if (Math.abs(v.z - view.z) + Math.abs(v.x - view.x) < 1e-6) return;
    Object.assign(view, v); root.style.setProperty('--hx-z', v.z); root.style.setProperty('--hx-x', v.x);
    clearTimeout(timer); timer = setTimeout(redraw, 100); // the hours on the axis and what has room for its words follow
  };
  // Where the pointer is on the time line: its box, and 0 to 1 across it. null when it is elsewhere.
  const over = e => {
    const el = line(); if (!el || !e.target.closest?.('.hx-axis, .hx-rows')) return null;
    const r = el.parentElement.getBoundingClientRect(), box = { left: r.left, right: r.right - 12, width: r.width - 12 }, p = (e.clientX - box.left) / box.width; // the last 12 px only let a label run over the edge
    return p >= 0 && p <= 1 ? { el, box, p, span: Number(el.dataset.span) } : null;
  };
  const mark = e => {
    const el = line(); if (!el) return;
    const o = over(e); el.classList.toggle('on', !!o && !dragged); if (!o || dragged) return;
    const chip = el.firstElementChild, x = o.p * o.box.width;
    chip.textContent = new Date(Number(el.dataset.now) + (view.x + o.p) / view.z * o.span * 36e5).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' });
    const half = chip.offsetWidth / 2; el.style.left = `${x}px`; chip.style.marginLeft = `${Math.max(half - x, Math.min(0, o.box.width - x - half))}px`; // the time stays inside the line's box
    const a = e.target.closest('.hx-proof, .hx-bar, .hx-soon, .hx-gap, .hx-more'); // so do the details of what is under it; a proof holds its card, the others have it beside them
    if (a) root.style.setProperty('--hx-tip', `${Math.min(o.box.right - 280, Math.max(o.box.left, e.clientX - 60)) - (a.matches('.hx-proof') ? a : a.parentElement).getBoundingClientRect().left}px`);
  };
  doc.addEventListener('wheel', e => {
    const o = over(e); if (!o) return;
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); show(zoomView(view, Math.exp(-e.deltaY * .01), o.p, o.span)); } // a pinch comes as a scroll with ctrlKey
    else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); show(clampView(view.z, view.x + e.deltaX / o.box.width, o.span)); }
    else return; // up and down scrolls the page
    mark(e);
  }, { passive: false });
  doc.addEventListener('gesturestart', e => { pinch = 1; if (over(e)) e.preventDefault(); }); // Safari and the Mac app
  doc.addEventListener('gesturechange', e => { const o = over(e); if (!o) return; e.preventDefault(); show(zoomView(view, e.scale / pinch, o.p, o.span)); pinch = e.scale; });
  doc.addEventListener('pointerdown', e => { dragged = false; const o = e.button === 0 && view.z > 1 ? over(e) : null; drag = o && { x: e.clientX, from: view.x, o }; });
  doc.addEventListener('pointermove', e => {
    if (drag && (dragged || Math.abs(e.clientX - drag.x) > 3)) { dragged = true; root.classList.add('hx-drag'); show(clampView(view.z, drag.from - (e.clientX - drag.x) / drag.o.box.width, drag.o.span)); }
    mark(e);
  });
  const stop = () => { drag = null; root.classList.remove('hx-drag'); };
  doc.addEventListener('pointerup', stop); doc.addEventListener('pointercancel', stop);
  doc.addEventListener('dragstart', e => { if (over(e)) e.preventDefault(); }); // a link under the pointer is not carried off
  doc.addEventListener('click', e => { if (dragged) { dragged = false; e.preventDefault(); e.stopPropagation(); } }, true); // a drag is no click
  root.addEventListener('pointerleave', () => line()?.classList.remove('on'));
  return f => { const el = line(); if (el) show(f ? zoomView(view, f, .5, Number(el.dataset.span)) : { z: 1, x: 0 }); }; // the buttons: around the middle, 0 for all of it
}
