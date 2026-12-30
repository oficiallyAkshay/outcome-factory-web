// Patch a live element to a new html string in place. A node that is the same kind stays the same object: its focus, its
// scroll and its typed text stay, and a click changes only the controls whose markup changed (the old way replaced the whole pane).
// Two rules on top of that:
//   keys   a child with an id, data-id or data-key is matched to the old child with the same key, wherever it sits, so a row
//          inserted above keeps every other row (its focus, caret and typed text) on its own node. Unkeyed children match in order.
//   owned  an element marked data-own is the page's own island (the graph canvas): morph keeps it and never touches what is
//          inside it, nor its style, and it only adds the markup's classes to its
//          class (the page that draws it sets the rest). Its other attributes follow the markup.
const same = (a, b) => a.nodeType === b.nodeType && (a.nodeType !== 1 || (a.tagName === b.tagName && a.namespaceURI === b.namespaceURI));
const keyOf = n => (n.nodeType === 1 ? n.getAttribute('id') || n.getAttribute('data-id') || n.getAttribute('data-key') || null : null);
const OWNED_KEEP = new Set(['class', 'style']);
function attrs(a, b, owned = false) {
  for (const { name, value } of [...b.attributes]) if (!(owned && OWNED_KEEP.has(name)) && a.getAttribute(name) !== value) a.setAttribute(name, value);
  if (owned) { for (const c of (b.getAttribute('class') ?? '').split(/\s+/)) if (c && !a.classList.contains(c)) a.classList.add(c); return; } // the markup's own classes are there too
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !(name === 'open' && b.hasAttribute('data-keep-open'))) a.removeAttribute(name); // data-keep-open: an open menu stays open through a redraw
}
function node(a, b, doc) {
  if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  if (b.hasAttribute('data-own')) return attrs(a, b, true); // the page draws inside it
  attrs(a, b);
  if (a.hasAttribute('data-since')) return; // a time's words are the page's to fill (mount.fillTimes), never the markup's
  if (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT') {
    if (doc.activeElement !== a) { if ('value' in b && a.value !== b.value && a.type !== 'file') a.value = b.value; }
    if (a.type === 'checkbox' || a.type === 'radio') a.checked = b.hasAttribute('checked');
    if (a.tagName === 'TEXTAREA') return;
  }
  kids(a, b, doc);
}
// Put x before ref. moveBefore (where the browser has it) keeps focus and state across the move; insertBefore is the fallback.
const place = (a, x, ref) => (a.moveBefore && x.parentNode === a ? a.moveBefore(x, ref) : a.insertBefore(x, ref));
function kids(a, b, doc) {
  // A keyed child the markup no longer has goes first: a node that stays then never moves past it (a move past a node can drop the focus).
  const want = new Set([...b.childNodes].map(keyOf).filter(k => k != null));
  for (const x of [...a.childNodes]) { const k = keyOf(x); if (k != null && !want.has(k)) x.remove(); }
  const old = [...a.childNodes], keyed = new Map(), used = new Set();
  for (const x of old) { const k = keyOf(x); if (k != null && !keyed.has(k)) keyed.set(k, x); }
  let j = 0, ref = a.firstChild; // j: the next unkeyed old child; ref: the node the next child goes before
  for (const y of [...b.childNodes]) {
    const k = keyOf(y);
    let x = null;
    if (k != null) { const c = keyed.get(k); if (c && !used.has(c) && same(c, y)) x = c; }
    else {
      while (j < old.length && (used.has(old[j]) || keyOf(old[j]) != null)) j++;
      if (j < old.length) { const c = old[j++]; if (same(c, y)) x = c; } // a different kind is not reused: it goes, the new node comes
    }
    if (x) {
      used.add(x); node(x, y, doc);
      if (x === ref) ref = ref.nextSibling; else place(a, x, ref);
    } else a.insertBefore(y, ref); // the new node itself moves over from the parsed copy (it is not used again)
  }
  for (const x of old) if (!used.has(x)) x.remove();
}
export function morph(el, html) {
  const doc = el.ownerDocument, t = doc.createElement('template'); t.innerHTML = html;
  kids(el, t.content, doc);
}
