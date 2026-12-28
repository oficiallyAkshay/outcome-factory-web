// Card pictures are held only while their card is near the canvas. A card picture is a whole screenshot shown 46 px high, and a
// web view keeps every loaded picture decoded at its full size: with some hundred cards on a graph, the pictures alone held
// hundreds of megabytes. A picture drawn as `data-src` gets its `src` while its card is in view (plus a margin) and loses it
// when the card leaves, so the view frees the decoded picture. Nothing else about the card changes.
export const PIC_MARGIN = 300; // pixels around the canvas in which a card's pictures stay loaded

const near = (r, c, m) => r.right >= c.left - m && r.left <= c.right + m && r.bottom >= c.top - m && r.top <= c.bottom + m;

// Load the pictures of the cards near the canvas and free the others. Returns how many pictures are loaded.
export function syncPictures(box, margin = PIC_MARGIN) {
  const c = box?.getBoundingClientRect?.();
  if (!c) return 0;
  let loaded = 0;
  for (const img of box.querySelectorAll('img[data-src]')) {
    const on = near(img.getBoundingClientRect(), c, margin);
    if (on) { if (!img.getAttribute('src')) img.setAttribute('src', img.getAttribute('data-src')); loaded++; }
    else if (img.getAttribute('src')) img.removeAttribute('src');
  }
  return loaded;
}

// Pan and zoom call this on every frame: the pass runs once the view rests for a moment, and at once when `now` is true (a draw).
export function syncSoon(box, now = false, ms = 120) {
  clearTimeout(box._picT);
  if (now) { box._picT = null; return syncPictures(box); }
  box._picT = setTimeout(() => { box._picT = null; syncPictures(box); }, ms);
  box._picT?.unref?.();
  return 0;
}
