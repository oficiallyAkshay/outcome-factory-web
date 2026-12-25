// The phone's Home (views/home-phone.js): the sheet of a workstream. A tap on a row opens it, the close button, a tap outside, Esc or a swipe
// down on its head closes it. Open sheet = S.home.sheet (a workstream id), so a redraw keeps it and a reload does not.
import { S, invalidate } from '../core/store.js';
import { register } from '../core/dispatch.js';

const H = S.home;
register('psheet', ({ e, args: [id] }) => { e.preventDefault(); H.sheet = id || null; invalidate(); if (id) globalThis.requestAnimationFrame?.(() => globalThis.document?.getElementById('pg-sheet')?.focus?.({ preventScroll: true })); });
globalThis.document?.addEventListener('keydown', e => { if (e.key === 'Escape' && H.sheet) { H.sheet = null; invalidate(); } });

// A swipe down on the sheet's grip or head follows the finger; past 80 px, or a quick flick, it closes, else it springs back.
let drag = null;
const sheetOf = el => el.closest?.('#pg-sheet');
globalThis.document?.addEventListener('pointerdown', e => {
  const grab = e.target.closest?.('[data-grab]'), sheet = grab && sheetOf(grab); if (!sheet || e.target.closest('button, a')) return;
  drag = { sheet, y0: e.clientY, t0: e.timeStamp, dy: 0, id: e.pointerId }; sheet.classList.add('drag'); sheet.setPointerCapture?.(e.pointerId);
});
globalThis.document?.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  drag.dy = Math.max(0, e.clientY - drag.y0); drag.sheet.style.transform = `translateY(${drag.dy}px)`;
});
const end = e => {
  if (!drag || e.pointerId !== drag.id) return;
  const { sheet, dy, t0 } = drag, flick = dy > 24 && dy / Math.max(1, e.timeStamp - t0) > 0.5; drag = null; sheet.classList.remove('drag');
  if (dy > 80 || flick) { H.sheet = null; invalidate(); } else { sheet.classList.add('snap'); sheet.style.transform = ''; }
};
globalThis.document?.addEventListener('pointerup', end);
globalThis.document?.addEventListener('pointercancel', end);
