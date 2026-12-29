// Marks a question's one scroll with data-more while content lies below its bottom edge, so graph.css can draw the cue.
// The graph's box scrolls in .qscroll; the Needs page and the full page scroll in the pane (or, on a phone, the whole .dec), and the graph's side pane shows the question in its own tab.
// --more-b lifts the cue clear of an answer bar that sits over the bottom of the scroll (a phone's bar sticks inside it).
const SEL = '.qnode .qscroll, .dec > .pane, .dec.norail, .gside.pane.q';
export function markMoreBelow(root = document) {
  for (const e of root.querySelectorAll(SEL)) {
    const room = e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY);
    e.toggleAttribute('data-more', room && e.scrollHeight - e.scrollTop - e.clientHeight > 2);
    const bar = e.querySelector('.qans'), box = e.getBoundingClientRect();
    e.style.setProperty('--more-b', `${bar ? Math.max(0, Math.round(box.bottom - bar.getBoundingClientRect().top)) : 0}px`);
  }
}
export function installMoreBelow() {
  let q = 0; const run = () => { q = 0; markMoreBelow(); };
  const later = () => { q ||= requestAnimationFrame(run); };
  document.addEventListener('scroll', later, true); addEventListener('resize', later);
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
}
