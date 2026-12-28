// The outcome rail: one card per outcome, grouped Running, Open, Ongoing, Reached.
import { esc } from '../ui/html.js';
import { FINAL_WAIT } from '../model/outcomes.js';
import { plural } from '../model/words.js';
import { trace, cells } from '../ui/cells.js';
import { outHref, outcomeMarks } from './shared.js';
import { deepKids, holdsOutcomes } from '../model/tree.js';
import { railGroups } from '../model/lists.js';
import { button } from '../ui/parts.js';

// The card says state through its marks: the cells (an ember cell is a question waiting), or for an ongoing outcome one dot
// (ember when a question waits). No status line under them.
const ongoingDot = asks => `<span class="hd ${asks ? 'w' : ''}" ${asks ? `role="img" aria-label="${plural(asks, 'question')}"` : 'aria-hidden="true"'}></span>`;
function countOf(o, byOut) {
  if (!o.n) return '';
  const holds = holdsOutcomes(o, byOut), kids = holds ? deepKids(o, { byOut }) : [];
  return `<span class="n">${holds ? kids.filter(k => k.stage === 'done').length : o.d}/${holds ? kids.length : o.n}</span>`;
}
const cardRight = (o, byOut) => (o.ongoing ? (o.reached ? '' : ongoingDot(o.asks.length)) : countOf(o, byOut));
const idRow = o => `<span class="idr"><span class="id">${esc(o.id)}</span>${o.sample ? '<span class="tag">Sample</span>' : ''}</span>`;

function card(o, sel, tab, byOut, ctx) {
  // The border carries one travelling light only while a review runs; other runs show as running cells.
  const review = !o.reached && o.live.some(l => (l.run?.job ?? l.t.job) === 'review');
  const cls = `cd ${o.reached ? 'dim' : ''}${review ? ' rv' : ''}`;
  const cur = o.id === sel ? 'aria-current="true"' : '';
  const m = o.ongoing ? null : outcomeMarks(o, { byOut, ctx });
  const marks = m ? cells(m.seg, 10, { ids: m.ids, act: `gstrip:${o.id}` }) : '';
  return `<a class="${cls}" href="${outHref(o.id, tab)}" data-out="${esc(o.id)}" ${cur}>${review ? trace() : ''}
    <span class="k">${idRow(o)}${cardRight(o, byOut)}</span><span class="t"><span>${esc(o.title)}</span></span>${o.finalWait && !review ? `<span class="s">${esc(FINAL_WAIT)}</span>` : ''}${marks}</a>`;
}

const SKEL_ROW = '<div style="padding:var(--s3)"><div class="skel" style="width:70%"></div><div class="skel" style="width:40%;margin-top:var(--s2)"></div></div>';
const skeleton = () => `<div class="rail-load" aria-busy="true">${[1, 2, 3, 4].map(() => SKEL_ROW).join('')}</div>`;
const findBox = q => `<input id="rail-q" class="rail-q" type="search" placeholder="Find an outcome" value="${esc(q)}" aria-label="Find an outcome" autocomplete="off">`;
const foldBtn = (n, open) => `<button type="button" class="grp fold" data-act="rail:done" aria-expanded="${!!open}">Reached <span>${n}</span><i>${open ? '▾' : '▸'}</i></button>`;

// tab: the outcome tab a card links to. byOut: outcome id to outcome, for outcomes that hold outcomes. ctx: the page's card context (answers being read).
export function railHtml(outs, sel, { q = '', showDone = false, tab = 'overview', app = false, byOut = {}, ctx = null } = {}) {
  if (!outs) return skeleton();
  const all = outs.length, { list, ql, live, one, on, done, doneOpen, doneShown } = railGroups(outs, { q, showDone, sel, byOut });
  const cd = o => card(o, sel, tab, byOut, ctx);
  const noneText = live.length ? '' : '<p class="zero" style="padding:0 var(--s3)">No outcomes</p>';
  return `${button('sm ghost rail-new', `href="#/new"`, `New outcome <kbd>${app ? '⌘N' : 'c'}</kbd>`, { tag: 'a' })}${all > 8 ? findBox(q) : ''}
    ${live.length ? `<div class="grp">Running</div>${live.map(cd).join('')}<div class="grp">Open</div>` : ''}
    ${one.map(cd).join('') || noneText}
    ${on.length ? `<div class="grp">Ongoing</div>${on.map(cd).join('')}` : ''}
    ${done.length ? `${foldBtn(done.length, doneOpen)}${doneShown.map(cd).join('')}` : ''}
    ${ql && !list.length ? '<p class="zero" style="padding:0 var(--s1)">No matches</p>' : ''}`;
}
