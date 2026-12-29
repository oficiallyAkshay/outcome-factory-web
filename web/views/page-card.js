// The web page card: one change at a time in one large before and after picture (the app's own compare, .cmp), a press for each
// change, and after the answer the steps until the change is live and what the engine found. Pure markup from the model.
import { changesOf, cardOn, CHOICES, stepsOf } from '../model/page-card.js';
import { esc } from '../ui/html.js';
import { settings } from '../model/owner-settings.js';
import { spotBoxesHtml, spotCardHtml, spotOpen, hintHtml } from '../ui/spot.js';

const pct = n => Math.round(Number(n) || 0);
const cmp = (before, after, split, { label = 'Before and after', left = 'Before', right = 'After', id = null } = {}) =>
  `<div class="cmp pgcmp" role="slider" tabindex="0" aria-label="${esc(label)}: move the line" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(split)}" style="--split:${pct(split)}%">`
  + `<img src="${esc(before)}" alt="${esc(left)}"><img class="aft" src="${esc(after)}" alt="${esc(right)}"><i class="hdl"></i><span class="tag l">${esc(left)}</span><span class="tag r">${esc(right)}</span>${id ? spotBoxesHtml(id) : ''}</div>`;

// The card of one question, with the change `st.at` shown. The card counts its changes apart from the open questions.
export function pageCardHtml(a, { changes, st, split = 50, note = false, draft = '', sent = null }) {
  const id = esc(a.t.id), n = changes.length, c = changes[st.at], p = c.pairs[0], last = st.at >= n - 1;
  const btn = (k, cls) => `<button type="button" class="${cls}" data-act="pcard:press:${id}:${k}" aria-pressed="${st.picks[st.at] === k}">${CHOICES[k]}</button>`;
  const err = sent?.err ? `<span class="msg-err">${esc(sent.msg || 'The answer was not sent.')}</span>` : '';
  const field = `<textarea class="field qnote" name="text" rows="3" ${note || draft || spotOpen(a.t.id) ? '' : 'hidden'} placeholder="${spotOpen(a.t.id) ? 'Write a note about this spot' : note ? 'Write a note for the build' : 'Anything to add'}" aria-label="Note">${esc(draft)}</textarea>`;
  return `<div class="pgcard" data-id="${id}"><form class="qbody pgform" data-act="pgform" data-id="${id}" autocomplete="off"${sent?.busy ? ' aria-busy="true"' : ''}>`
    + `<div class="pghead"><b>${esc(c.name)}</b><span class="pgpos" role="status" aria-live="polite">${st.at + 1} of ${n}</span></div>`
    + `${c.text ? `<p class="qtext">${esc(c.text)}</p>` : ''}`
    + cmp(p.before, p.after, split, { label: `${c.name}, before and after`, id: a.t.id }) + hintHtml(a.t.id)
    + `<div class="pgcap"><span>${esc([p.label, p.size].filter(Boolean).join(' · '))}</span><button type="button" class="lnk" data-act="pcard:zoom:${id}">Open large</button></div>`
    + spotCardHtml(a.t.id, field, { note })
    + `<div class="qft">${st.at > 0 ? `<button type="button" class="qsec" data-act="pcard:back:${id}">Back</button>` : ''}`
    + `<div class="qtools">${last ? `<span class="pghint">The last press sends your answer for all ${n} change${n === 1 ? '' : 's'}.</span>` : ''}${err}</div>`
    + `<button type="button" class="qsec" data-act="pcard:note:${id}">Add note</button>`
    + `${c.page ? `<a class="qsec lnk" href="${esc(c.page)}" target="_blank" rel="noopener">Open page</a>` : ''}`
    + `<button type="button" class="qsec" data-act="pcard:else:${id}">Something else</button>`
    + `${btn('keep', 'qsec')}${btn('ship', 'qadd')}</div></form></div>`;
}

// The card, or null when it cannot show: off, no pairs, or a fault in drawing it. The question then shows in today's form.
export function pageCardOrNull(a, { on, st, split, note, draft, sent, api = '', changes = null } = {}) {
  if (!on) return null;
  try {
    const cs = Array.isArray(changes) ? changes : changesOf(a.q, api);
    if (!cs) return null;
    return pageCardHtml(a, { changes: cs, st, split, note, draft, sent });
  } catch { return null; }
}

// After the answer: for each change the steps until it is live, then what the engine found.
export function pageResultHtml(a, { changes, split = 50 }) {
  const one = c => {
    const l = c.live, steps = `<ol class="pgsteps">${stepsOf(l).map(s => `<li${s.done ? ' class="done"' : ''}>${esc(s.label)}</li>`).join('')}</ol>`;
    let found;
    if (l.state === 'matches') found = '<p class="pgfound">The look is live.</p>';
    else if (l.state === 'differs') {
      const fix = l.fix ? ` Fix ticket: <b>${esc(l.fix)}</b>.` : '';
      const both = l.before && l.after ? cmp(l.before, l.after, split, { label: `${c.name}, approved and live`, left: 'Approved', right: 'Live' }) : '';
      found = `<p class="pgfound">The live page differs from the approved picture.${fix}</p>${both}`;
    }
    else if (l.state === 'not-compared') found = `<p class="pgfound">Live, not compared${l.why ? `: ${esc(l.why)}` : '.'}</p>`;
    else found = '<p class="pgfound">This change is not live yet.</p>';
    return `<section class="pgres"><b>${esc(c.name)}</b>${steps}${found}</section>`;
  };
  return `<div class="qbody pgresults">${changes.map(one).join('')}</div>`;
}

// pcard: { st, else, split } of the card; with the setting off, no pairs, or Something else pressed, the question draws in its ordinary form.
export const pageCardFor = (a, { pcard, note, draft, sent, api }) => (pcard && !pcard.else ? pageCardOrNull(a, { on: cardOn(settings()), st: pcard.st, split: pcard.split ?? 50, note, draft, sent, api }) : null);
// An answered page card inside an earlier round: the steps to live and what the engine found, while the setting is on.
export const pageRound = (r, api) => { try { const cs = r.answer?.body?.card === 'page' && cardOn(settings()) ? changesOf(r.q, api) : null; return cs ? pageResultHtml({ t: { id: '' }, q: r.q }, { changes: cs }) : ''; } catch { return ''; } };
