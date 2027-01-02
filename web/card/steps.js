// The agent's step text on a badge or a cell's hover: it rotates through its steps every few seconds, and when the text changes
// the new text rises in. The flip runs from the rotation tick and from flipCheck(root), which
// app.js calls after a draw; nothing watches the document.
const FLIP = '.oc-badge.rev > span, .oc-tip .m.r > span';
const ROT = '.oc-tip .m.r > span[data-all], .oc-badge.rev span[data-all]';
const seen = new Map();
const SEEN_MAX = 2000; // far above the step texts one page draws
export const heldSeen = () => seen.size;
let turn = 0;
// What a step text is, across draws: a cell's by its ticket, a badge or tip's by the outcome card it sits on (on the graph, in a
// pop, on a page), never by its own words (a key that is the text itself never sees the text change).
export function flipKey(sp) {
  const tk = sp.closest('.oc-tk')?.dataset.tk; if (tk) return `tk:${tk}`;
  const oc = sp.closest('[data-oc]')?.dataset.oc, part = sp.closest('.oc-badge') ? 'badge' : 'tip';
  if (oc) return `oc:${oc}:${part}:${sp.closest('.oc-pop')?.dataset.depth ?? ''}`;
  return sp.closest('.gn')?.dataset.id ?? sp.closest('.oc-pop')?.dataset.depth ?? sp.textContent;
}
// Flip every step text whose words changed since it was last seen. A first sight only records.
export function flipCheck(root = document) {
  for (const sp of root.querySelectorAll(FLIP)) {
    const k = flipKey(sp), was = seen.get(k);
    if (was !== undefined && was !== sp.textContent) { sp.classList.remove('flip'); void sp.offsetWidth; sp.classList.add('flip'); }
    seen.set(k, sp.textContent);
  }
  if (seen.size > SEEN_MAX) seen.clear(); // a key of a card that left the page is never seen again; a first sight after the clear only records
}
// The next step of every rotating text; a redraw keeps the same turn because the turn is counted here, not in the markup.
// Put the current turn's step text on every rotating text under root (a hover built just now starts on the turn the page is on).
export function showTurn(root) {
  for (const sp of root.querySelectorAll(ROT)) { try { const all = JSON.parse(sp.dataset.all); if (all.length > 1) sp.textContent = all[turn % all.length]; } catch {} }
}
export function rotateSteps(root = document) {
  flipCheck(root); turn++;
  showTurn(root);
  flipCheck(root);
}
