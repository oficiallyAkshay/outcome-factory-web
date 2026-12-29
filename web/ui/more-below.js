// A question has one scroll. While part of it lies below that scroll's bottom edge, the answer bar says so in its own top row (a button with the
// count of options still out of view; it scrolls down by a page). The row is part of the bar, on the bar's own surface: it never lies over the text.
// The graph's box scrolls in .qscroll (its bar is a sibling); the Needs page and the full page scroll in the pane (or, on a phone, the whole .dec), the bar sticks inside it.
const SEL = '.qnode .qscroll, .dec > .pane, .dec.norail, .gside.pane.q';
const label = n => (n ? `${n} more below` : 'More below'); // short: the box on a zoomed-out graph is narrow
export function markMoreBelow(root = document) {
  const claimed = new Set(); // several selectors can match one question (the page and its pane); the one that really scrolls owns the bar's row
  for (const e of root.querySelectorAll(SEL)) {
    const bar = e.querySelector('.qans') ?? e.parentElement?.querySelector(':scope > .qans');
    const room = e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY);
    const more = room && e.scrollHeight - e.scrollTop - e.clientHeight > 2;
    if (e.hasAttribute('data-more') !== more) e.toggleAttribute('data-more', more);
    if (!bar || !room) continue;
    claimed.add(bar);
    let cue = bar.querySelector(':scope > .qmore');
    if (!cue) { // the row keeps its height while the scroll overflows, so the bar never jumps when the last part comes into view
      cue = document.createElement('button'); cue.type = 'button'; cue.className = 'qmore';
      cue.addEventListener('click', () => e.scrollBy({ top: Math.round(e.clientHeight * 0.8), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
      bar.prepend(cue);
    }
    const edge = Math.min(e.getBoundingClientRect().bottom, bar.getBoundingClientRect().top);
    const hidden = more ? [...e.querySelectorAll('.qopts .op, .plist .op')].filter(o => o.getBoundingClientRect().bottom > edge + 2).length : 0;
    const text = more ? `↓ ${label(hidden)}` : '';
    if (cue.textContent !== text) cue.textContent = text;
    const v = more ? '' : 'hidden'; if (cue.style.visibility !== v) cue.style.visibility = v;
    if (cue.tabIndex !== (more ? 0 : -1)) cue.tabIndex = more ? 0 : -1;
  }
  for (const cue of root.querySelectorAll('.qans > .qmore')) if (!claimed.has(cue.parentElement)) cue.remove();
}
export function installMoreBelow() {
  let q = 0; const run = () => { if (q) { cancelAnimationFrame(q); clearTimeout(q); } q = 0; markMoreBelow(); };
  // a frame callback never fires in a window that is not on screen (and can lag in WebKit), so a timer races it
  const later = () => { if (!q) { q = requestAnimationFrame(run); setTimeout(() => q && run(), 60); } };
  document.addEventListener('scroll', later, true); addEventListener('resize', later);
  document.addEventListener('load', later, true); document.fonts?.addEventListener?.('loadingdone', later); // pictures and fonts that arrive grow the scroll without touching the page tree
  later();
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
}
