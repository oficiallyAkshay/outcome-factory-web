// The update window, from the page's own dialog parts (.scrim, .dialog, .btn) and the Outcome Factory mark: one modal for
// every phase of an update. The decisions are web/model/update.js; this only draws them.
import { esc } from '../ui/html.js';
import { updatePlan } from '../model/update.js';
import { markSvg } from './status.js';

const bar = b => (b == null ? ''
  : b === 'busy' ? '<div class="upd-bar busy" role="progressbar" aria-label="Installing"><i></i></div>'
    : `<div class="upd-bar" role="progressbar" aria-label="Downloaded" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${b}"><i style="width:${b}%"></i></div>`);

const changed = p => (p.notesWait ? '<p class="upd-wait" aria-busy="true">Reading what changed…</p>'
  : p.notes ? `<ul class="upd-notes" aria-label="What changed">${p.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '');

// u: the state (model/update.js readUpdate), or null for no window; notes: the lines of what changed, undefined while they load.
// docked: What's new shows, so the window sits at the top right with no scrim and is not modal: it never covers the card.
export function updateHtml(u, notes, { docked = false } = {}) {
  const p = updatePlan(u, notes);
  if (!p) return '';
  const last = p.acts.length - 1;
  const acts = p.acts.map(([a, l], i) => `<button type="button" class="btn${i === last ? ' acc' : ' ghost'}" data-act="upd:${a}"${i === last ? ' data-upd-main' : ''}>${esc(l)}</button>`).join('');
  const busy = u.phase === 'downloading' || u.phase === 'installing';
  return `<div class="${docked ? 'upd-dock' : 'scrim upd-scrim'}"><div class="dialog upd" role="dialog" aria-modal="${!docked}" aria-labelledby="upd-title" aria-describedby="upd-ver" data-phase="${esc(u.phase)}">
    <header class="upd-head">${markSvg(`upd-mark${busy ? ' busy' : ''}`)}<div><h2 id="upd-title">${esc(p.title)}</h2><p class="upd-ver" id="upd-ver">${esc(p.ver)}</p></div></header>
    ${changed(p)}${bar(p.bar)}${p.line ? `<p class="upd-line">${esc(p.line)}</p>` : ''}
    <div class="upd-acts">${acts}</div>
  </div></div>`;
}
