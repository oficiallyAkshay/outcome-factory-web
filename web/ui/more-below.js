// Marks a question's one scroll with data-more while content lies below its bottom edge, so graph.css can draw the cue.
// The graph's box scrolls in .qscroll; the Needs page and the full page scroll in the pane (or, on a phone, the whole .dec), and the graph's side pane shows the question in its own tab.
// --more-b lifts the cue clear of an answer bar that sits over the bottom of the scroll (a phone's bar sticks inside it).
const SEL = '.qnode .qscroll, .dec > .pane, .dec.norail, .gside.pane.q';
export function markMoreBelow(root = document) {
  for (const e of root.querySelectorAll(SEL)) {
    const room = e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY);
    const more = room && e.scrollHeight - e.scrollTop - e.clientHeight > 2;
    e.toggleAttribute('data-more', more);
    if (e.matches('.qnode .qscroll')) { // the graph box: a real element over the lower edge, since a sticky strip drifts in WebKit on the canvas
      let cue = e.parentElement.querySelector(':scope > .more-cue');
      if (more && !cue) { cue = document.createElement('div'); cue.className = 'more-cue'; cue.setAttribute('aria-hidden', 'true'); cue.textContent = 'More below \u2193'; e.parentElement.append(cue); }
      if (cue && !more) cue.remove();
      if (cue) { const gk = parseFloat(getComputedStyle(e).getPropertyValue('--gk')) || 1, h = 40 / gk; Object.assign(cue.style, { left: `${e.offsetLeft}px`, width: `${e.offsetWidth}px`, top: `${e.offsetTop + e.clientHeight - h}px` }); }
    }
    const bar = e.querySelector('.qans'), box = e.getBoundingClientRect();
    e.style.setProperty('--more-b', `${bar ? Math.max(0, Math.round(box.bottom - bar.getBoundingClientRect().top)) : 0}px`);
  }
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
