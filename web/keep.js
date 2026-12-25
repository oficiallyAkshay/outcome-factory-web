// An open question stays as it is while the page redraws around it: a background load redraws the graph
// every second or two, and a question box or pane that is open and unchanged must keep its DOM node, so no focus, selection,
// draft, scroll or chosen option is lost. stash() takes what the node holds before the redraw; keepIf() puts the same node
// back in place of the fresh one when the question is the same, and says whether it did.

// The question's identity: its HTML without the text typed into the answer field (the typing is already in the node).
export const askKey = html => String(html ?? '').replace(/<textarea\b[^>]*>[\s\S]*?<\/textarea>/g, '<textarea></textarea>').replace(/(<input\b[^>]*?)\svalue="[^"]*"/g, '$1').replace(/<button type="button" class="qsec" data-act="gnote:[^"]*">Add note<\/button>/g, '')
  // The shut + tool shows with the note, as Add note hides with it: text typed into the note never redraws the box.
  .replace(/<span class="attool"><button type="button" class="attb" data-act="attmenu:[^"]*"[\s\S]*?<\/span>/g, '');

export function stash(el, doc = globalThis.document) {
  if (!el) return null;
  const a = doc.activeElement, g = doc.getSelection?.();
  return {
    el, key: el._askKey ?? null,
    scroll: [el, ...el.querySelectorAll('*')].filter(x => x.scrollTop > 0).map(x => [x, x.scrollTop]),
    focus: a && a !== el && el.contains(a) ? { el: a, s: a.selectionStart ?? null, e: a.selectionEnd ?? null } : null,
    range: g?.anchorNode && !g.isCollapsed && el.contains(g.anchorNode) ? [g.anchorNode, g.anchorOffset, g.focusNode, g.focusOffset] : null,
  };
}

// fresh: the node just drawn; html: its source. Returns the node that stays in the page.
// key: the question's own identity (ticket, round, picks, note, send state), when the caller has it. Other text in the box
// (a count, a time) then never swaps the node: the box stays put while it is open.
export function keepIf(st, fresh, html, doc = globalThis.document, own = null) {
  const key = own ?? askKey(html);
  if (!st || !fresh || st.key !== key) { if (fresh) fresh._askKey = key; return fresh; }
  fresh.replaceWith(st.el);
  for (const [x, top] of st.scroll) x.scrollTop = top;
  const f = st.focus;
  if (f) { try { f.el.focus({ preventScroll: true }); if (f.s != null && f.el.setSelectionRange) f.el.setSelectionRange(f.s, f.e); } catch { /* a node that cannot take focus */ } }
  if (st.range) { try { doc.getSelection().setBaseAndExtent(...st.range); } catch { /* the text is gone */ } }
  return st.el;
}
