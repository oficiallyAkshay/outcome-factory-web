// The markdown card of a question that carries a versioned file (model/filecard.js). One part of the question page: the file with its
// changes (or whole), and the buttons that answer it. Built only from the page's own parts: the document box (.qdoc), the small buttons
// (.qsec), the primary button (.qadd), the note field. The old and new text say so in words for a screen reader (.vh), not by colour alone.
import { esc, prose } from '../ui/html.js';
import { markdown } from '../ui/markdown.js';
import { dateWord } from '../model/words.js';
import { FIRST_CHANGES, fileCardOf } from '../model/filecard.js';

const part = (label, html) => `<span class="vh">${label}: </span>${html}`;
function changeHtml(c) {
  const where = c.heading ? `<b>${esc(c.heading)}</b>` : '<b>Top of the file</b>';
  const old = c.old != null ? `<del class="fc-old">${part('Old text', prose(c.old))}</del>` : '';
  const now = `<ins class="fc-new">${part(c.status === 'added' ? 'Added text' : 'New text', prose(c.text))}</ins>`;
  const moved = c.status === 'moved' ? `<small>Moved${c.from ? ` from ${esc(c.from)}` : ''}</small>` : '';
  return `<li class="fc-ch">${where}${moved}${old}${now}</li>`;
}
const removedHtml = r => `<li class="fc-ch"><b>${esc(r.heading || 'Top of the file')}</b><small>Removed</small><del class="fc-old">${part('Old text', prose(r.text))}</del></li>`;

export function fileCardHtml(a, fc, { st = {}, doc = {}, draft = '', sent = null, api = '' } = {}) {
  const id = esc(a.t.id), h = esc(fc.hash), name = esc(fc.name);
  const head = fc.whole === 'first' ? `First version, shown whole`
    : fc.whole === 'most' ? `More than half of it changed since v${fc.from ?? 'earlier'}, shown whole`
    : `Changed since v${fc.from}, which you read${fc.readDate ? ` on ${esc(dateWord(fc.readDate))}` : ''}`;
  const canSwitch = !fc.whole; // a first version, or one that mostly changed, is already whole
  const whole = fc.whole ? true : !!st.whole;
  const sw = canSwitch ? `<button type="button" class="qsec" data-act="fview:${id}:${whole ? 'changes' : 'whole'}" aria-pressed="false">${whole ? 'Show the changes' : 'Show the whole file'}</button>` : '';
  const dl = `<a class="qsec" href="${esc(fc.doc.href)}" download="${name}" data-act="docsave:${h}:${name}">Download</a>`;
  let body;
  if (whole) {
    body = doc.error ? `<p class="msg-err" role="status">${esc(doc.error)}</p>`
      : doc.text == null ? '<div class="skel" style="width:70%"></div>' : `<div class="md" tabindex="0" aria-label="${esc(fc.doc.title)}">${markdown(doc.text)}</div>`;
  } else {
    const all = [...fc.changes.map(changeHtml), ...fc.removed.map(removedHtml)];
    const shown = st.more ? all : all.slice(0, FIRST_CHANGES), rest = all.length - shown.length;
    body = all.length ? `<ol class="fc-list" aria-label="Changes">${shown.join('')}</ol>${rest > 0 ? `<button type="button" class="qsec" data-act="fmore:${id}">${rest} more ${rest === 1 ? 'change' : 'changes'}</button>` : ''}`
      : '<p class="f">Nothing changed in the words of this version.</p>';
  }
  return `<div class="qdoc fcard" data-key="fcard-${h}"><div class="qdoc-h"><span class="qdoc-t"><b>${esc(fc.doc.title)}</b><span class="qver now">v${fc.version}</span><small>${head}</small></span>${sw}${dl}
    <button type="button" class="qsec" data-act="fclose:${id}">Close</button></div>${body}</div>`;
}

// The buttons of a question with no choices of its own (or only yes and no). Add note opens the page's note field; Change it first asks
// what should change and sends nothing while that is empty; the primary button names the version.
export function fileCardButtons(a, fc, { st = {}, draft = '', sent = null, noteOpen = false }) {
  const id = esc(a.t.id);
  const err = sent?.err && sent.id === a.t.id ? `<span class="msg-err" role="status">${esc(sent.msg ?? 'This answer cannot be sent.')}</span>` : st.empty ? '<span class="msg-err" role="status">Write what should change.</span>' : '';
  const busy = sent?.busy && sent.id === a.t.id;
  const field = (st.change || noteOpen || draft)
    ? `<textarea class="field qnote" id="p-ans" name="text" rows="3" placeholder="${st.change ? 'What should change?' : 'Anything to add'}" aria-label="${st.change ? 'What should change' : 'Note'}">${esc(draft)}</textarea>` : '';
  const send = st.change ? `<button type="button" class="qadd" data-act="fsend:${id}"${busy ? ' disabled aria-busy="true"' : ''}>Send what should change</button>` : '';
  return `<div class="qans">${field}<div class="qft"><div class="qtools">${err}</div>${noteOpen || st.change ? '' : `<button type="button" class="qsec" data-act="gnote:${id}">Add note</button>`}`
    + `${st.change ? '' : `<button type="button" class="qsec" data-act="fchange:${id}">Change it first</button>`}${send}`
    + `<button type="button" class="qadd" data-act="fapprove:${id}"${busy ? ' disabled aria-busy="true"' : ''}>${busy ? 'Sending…' : `Approve v${fc.version}`}</button></div></div>`;
}

// The card and its document part, or { fc: null } when there is no card or drawing it faults: the plain question then stands.
export function tryFileCard(a, q, { api, hist, st, docs }) {
  try { const fc = fileCardOf(q, { api, ...hist }); return fc ? { fc, docPart: fileCardHtml(a, fc, { st, doc: docs[fc.hash] ?? {}, api }) } : { fc: null }; } catch { return { fc: null }; }
}
