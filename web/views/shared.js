// Pieces several surfaces draw: the link builder, an outcome's cell letters (the outcome map comes in as `byOut`), a ticket's cell.
import { makeHash } from '../model/route.js';
import { cellOf, CELLS, holderOf } from '../model/cells.js';
import { cellHtml } from '../ui/cells.js';
import { holdsOutcomes, liveIds, deepKids } from '../model/tree.js';

// A link to an outcome, one of its tabs, or one of its tickets: always through makeHash, the one route builder.
export const outHref = (id, tab, ticket) => makeHash({ view: 'outcomes', id, tab, ticket });

// An outcome's progress marks, done first: each cell's letter and the ticket it stands for, so a click on it opens that ticket.
export const outcomeMarks = (o, { byOut = {}, ctx = null } = {}) => {
  const sub = holdsOutcomes(o, byOut), live = sub ? liveIds(byOut) : new Set(o.live.map(l => l.t.id));
  const list = (sub ? deepKids(o, { byOut }) : o.kids).map(t => ({ id: t.id, c: cellOf(t, { live, reading: ctx?.reading, ci: ctx?.ci }), t })).sort((a, b) => CELLS.indexOf(a.c) - CELLS.indexOf(b.c));
  return { seg: list.map(m => m.c).join(''), ids: list.map(m => m.id), holders: list.map(m => holderOf(m.t, m.c)) };
};
export const outcomeSeg = (o, opts) => outcomeMarks(o, opts).seg;

// A ticket's mark is one square cell, as on the rail; ctx brings the answers being read (an 'a' cell). A ticket the tracker marks in progress with no engine run is an outline that stays still.
export const stageCell = (t, live, ctx = null) => { const c = cellOf(t, { live: live ? new Set([t.id]) : new Set(), reading: ctx?.reading, ci: ctx?.ci }); return cellHtml(c, { holder: holderOf(t, c) }); };
