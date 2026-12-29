// Marks a question's one scroll with data-more while content lies below its bottom edge, so graph.css can draw the cue.
const SEL = '.qnode .qscroll';
export function markMoreBelow(root = document) {
  for (const e of root.querySelectorAll(SEL)) e.toggleAttribute('data-more', e.scrollHeight - e.scrollTop - e.clientHeight > 2);
}
export function installMoreBelow() {
  let q = 0; const run = () => { q = 0; markMoreBelow(); };
  const later = () => { q ||= requestAnimationFrame(run); };
  document.addEventListener('scroll', later, true); addEventListener('resize', later);
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
}
