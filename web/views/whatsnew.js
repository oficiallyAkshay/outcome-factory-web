// What's new, built to the approved benchmark: a corner card when the app
// opens after an update; the What's new page with the notes grouped by the day they shipped, two equal cards across (one on a
// narrow window), each the note's drawn picture, its title, its sentence, its version and Show me; the note's detail; and the
// walkthrough card that Show me in the app opens over the real page. Every word, picture and step comes from the engine's notes
// feed (GET /api/notes). Pure: the plan (model/whatsnew.js) comes in.
import { esc } from '../ui/html.js';
import { cornerWords, noteGroups, planNotes } from '../model/whatsnew.js';
import { settings } from '../model/owner-settings.js';

// The corner card: its picture, a file in the app (it never loads a video or a remote picture, so it shows with no network and
// for a release with no picture), the new version, the count of each kind of change, See them and a close.
export const CORNER_ART = 'art/whats-new.webp';
export function cornerHtml(plan) {
  const w = cornerWords(plan);
  return `<aside class="wn-corner" role="status" aria-label="What's new">
    <div class="wn-thumb"><img class="wn-pic" src="${CORNER_ART}" alt=""></div>
    <div class="wn-cw"><b>${esc(w.head)}</b><span>${esc(w.sub)}</span></div>
    <button type="button" class="btn acc" data-act="wn:open">See them</button>
    <button type="button" class="btn ghost sm wn-x" data-act="wn:close" aria-label="Close What's new">×</button>
  </aside>`;
}

// The note's picture on the dot grid; a note with none keeps the empty grid, so every card has the same height.
const stage = (n, big = false) => `<div class="wn-stage${big ? ' big' : ''}">${n.picture ? `<img class="wn-pic" src="${esc(n.picture)}" alt="" loading="lazy">` : ''}</div>`;
const TAG = { fix: 'Fixed', security: 'Security' }; // a feature, the most of them, carries no tag

// One note card: picture, title, sentence, then its tag and Show me on one row at the bottom, so every card is the same height.
const cardHtml = n => `<li class="wn-card">
    ${stage(n)}
    <div class="wn-txt">
      <h3>${esc(n.title)}</h3>
      <p>${esc(n.text)}</p>
      <div class="wn-meta">${TAG[n.kind] ? `<span class="wn-tag">${TAG[n.kind]}</span>` : ''}<span class="wn-ver">${esc(n.version)}</span><button type="button" class="wn-go" data-act="wn:note:${esc(n.id)}">Show me</button></div>
    </div>
  </li>`;

// The note's detail: the big picture, its version and day, the title and sentence, Show me in the app, and the way to the next note.
function detailHtml(notes, id) {
  const i = notes.findIndex(n => n.id === id);
  if (i < 0) return '';
  const n = notes[i], eyebrow = [n.version, n.day].filter(Boolean).join(' · ');
  const tour = n.steps.length ? `<button type="button" class="btn acc" data-act="wn:tour:${esc(n.id)}">Show me in the app</button>` : '';
  const prev = notes[i - 1], next = notes[i + 1];
  return `<div class="wn-scrim" data-act="wn:note:"></div>
  <div class="wn-detail" role="dialog" aria-modal="true" aria-labelledby="wn-dt">
    <button type="button" class="btn ghost sm wn-dx" data-act="wn:note:" aria-label="Close">×</button>
    ${stage(n, true)}
    <div class="wn-dtxt">
      <div class="wn-eye">${esc(eyebrow)}</div>
      <h2 id="wn-dt">${esc(n.title)}</h2>
      <p>${esc(n.text)}</p>
      <div class="wn-dfoot">${tour}<span class="sp"></span><span class="wn-of">${i + 1} of ${notes.length}</span>
        <button type="button" class="btn sm" data-act="wn:note:${esc(prev?.id ?? '')}" ${prev ? '' : 'disabled'} aria-label="Previous">‹</button>
        <button type="button" class="btn sm" data-act="wn:note:${esc(next?.id ?? '')}" ${next ? '' : 'disabled'} aria-label="Next">›</button></div>
    </div>
  </div>`;
}

// The What's new page. `from` names the page under it; `note` is the open detail's id.
export function pageHtml(plan, { from = '', note = null } = {}) {
  const groups = noteGroups(plan);
  const notes = groups.flatMap(g => g.notes.map(n => ({ ...n, day: g.day })));
  const body = groups.length ? groups.map(g => `<section class="wn-group">
      <h2>${esc(g.day || g.versions)}${g.day ? ` <span>· ${esc(g.versions)}</span>` : ''}</h2>
      <ul class="wn-grid">${g.notes.map(cardHtml).join('')}</ul>
    </section>`).join('') : '<p class="wn-none">No notes yet.</p>';
  return `<div class="wn-page" role="dialog" aria-modal="true" aria-labelledby="wn-title">
    <header class="wn-head"><button type="button" class="btn ghost" data-act="wn:close">‹ ${from ? `Back to ${esc(from)}` : 'Back'}</button><h1 id="wn-title">What's new</h1></header>
    <div class="wn-body">${body}
      ${settings().whatsNewSite ? `<a class="wn-older" href="${esc(settings().whatsNewSite)}" target="_blank" rel="noopener">Older releases ↗</a>` : ''}
    </div>
    ${note ? detailHtml(notes, note) : ''}
  </div>`;
}

// The walkthrough card over the real page: the note's picture, its version and title, this step's words, and Skip and Next.
// The ring that marks the step's part is placed by the controller once the page has drawn.
export function tourHtml(n, step) {
  const s = n.steps[step], last = step === n.steps.length - 1;
  return `<div class="wn-ring" id="wn-ring" aria-hidden="true"></div>
  <aside class="wn-coach" id="wn-coach" role="dialog" aria-label="${esc(n.title)}">
    ${stage(n)}
    <div class="wn-ctxt">
      <div class="wn-cver">${esc(n.version)}</div>
      <b>${esc(n.title)}</b>
      <p>${esc(s.text)}</p>
      <div class="wn-cfoot"><span class="wn-of">${step + 1} of ${n.steps.length}</span><span class="sp"></span>
        <button type="button" class="btn sm" data-act="wn:tourend">${last ? 'Close' : 'Skip'}</button>
        ${last ? '' : '<button type="button" class="btn sm acc" data-act="wn:tournext">Next</button>'}</div>
    </div>
  </aside>`;
}

// What the What's new layer holds: nothing, the walkthrough, the corner card, or the page.
export function whatsNewHtml(wn) {
  if (!wn?.plan) return '';
  if (wn.tour) { const n = planNotes(wn.plan).find(x => x.id === wn.tour.id); return n ? tourHtml(n, wn.tour.step) : ''; }
  return wn.open ? pageHtml(wn.plan, { from: wn.from ?? '', note: wn.note ?? null }) : cornerHtml(wn.plan);
}
