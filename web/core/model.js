// What the page works out from S: the derived model (derive) and read-only questions about it (the outcome list, the open
// questions, the graph's data, the order of a list). Nothing here touches the DOM or the engine; only derive() (called by the load
// controller) and setPick() (called by the answer controls) write.
import { viewModel, counts } from './vm.js';
import { KEYS, kept, readLayout, local } from './persist.js';
import { streamOf, viewOf, looseOf, nodeScope } from '../model/stream-layout.js';
import { S, touch } from './store.js';
import { splitWaits, openQuestion } from '../model/questions.js';
import { outcomes } from '../model/outcomes.js';
import { planted } from '../model/chat-plant.js';
import { stickHolders } from '../model/cells.js';
import { makeHash } from '../model/route.js';
import { factoryName } from '../model/status.js';
import { ACCENT, accentOk } from '../model/setup.js';
import { lessonOrder } from '../model/lessons.js';
import { TICKET_GROUPS, railGroups } from '../model/lists.js';

const logoMem = new Map(); // what logo each running cell shows since when (model/cells.js stickHolders)
// ---- Derived once per load --------------------------------------------------------------------------------------
export function derive(s = S) {
  counts.derives++;
  const plant = planted(!!s.chatPlant); // the chat press's two questions, only on a page opened for the press
  for (const id of Object.keys(plant.detail)) { s.detail[id] = plant.detail[id]; s.detailAt[id] = null; s.asking?.add(id); } // detailAt null: the engine is never asked for them
  s.tv = s.tickets || plant.tickets.length ? splitWaits(stickHolders([...(s.tickets ?? []), ...plant.tickets].filter(t => t.stage !== 'cancelled'), logoMem, Date.now()), s.detail, s.asking) : null;
  s.outs = s.tv ? outcomes(s.tv, { now: Date.now(), avgMs: (s.stats?.claim_to_done?.last5?.ms?.length ?? 5) >= 3 ? s.stats?.claim_to_done?.last5?.avg_ms ?? null : null, slots: s.stats?.slots?.total ?? 1, runs: s.runs, cancelled: new Set((s.tickets ?? []).filter(t => t.stage === 'cancelled').map(t => t.id)) }) : null;
  touch(); // the model changed: the view model is built again
}

// ---- Settings read from the browser ------------------------------------------------------------------------------
export const savedAccent = () => { const c = kept(KEYS.accent); return accentOk(c) ? c.toUpperCase() : ACCENT; };
export const savedName = () => kept(KEYS.name) ?? '';
// The stored spots and frames of a graph level: the engine's for a work stream it keeps (ctl/layout.js), else this browser's.
export function savedLayout(scope, s = S) {
  const ws = streamOf(scope), l = ws ? s.layouts[ws] : null;
  if (!l) return { ws: null, saved: readLayout(local(), scope), frames: [], notes: {}, noteSizes: {}, streamNotes: [] };
  const v = viewOf(l);
  return { ws, ...v, saved: { ...readLayout(local(), nodeScope(scope)), ...v.saved } };
}
// A moved card no frame holds is saved for this graph level (its Reset layout button is on).
export const hasLayout = scope => looseOf(savedLayout(scope)).length > 0;
export const nameShown = () => factoryName(savedName());

// ---- Outcomes and questions: the lists themselves are read from the view model (core/vm.js), which works each out once per draw --
// What makes an open question box change: the question (ticket and round) and what you did in it. Nothing else redraws it.
// A pick belongs to one question, a ticket's round: the next round starts untouched (its own suggestion stands).
const roundOf = id => openQuestion(S.detail[id]?.entries ?? [])?.round ?? null;
export const pickOf = id => (S.pickRound[id] === undefined || S.pickRound[id] === roundOf(id) ? S.pick[id] : undefined);
export const setPick = (id, value) => { S.pick[id] = value; S.pickRound[id] = roundOf(id); };

export const askState = id => id ? JSON.stringify([id, roundOf(id), pickOf(id) ?? null, !!S.noteOpen[id], S.sent?.id === id ? [S.sent.err ?? null, S.sent.msg ?? null, S.sent.code ?? null] : null]) : null;
// Where an answer goes after it is sent: the next unanswered question after it in its list, back to the start only past the end
//.
export const nextAskAfter = (id, list = viewModel().asks) => {
  const ids = list.map(a => a.t.id), i = ids.indexOf(id);
  return [...ids.slice(i + 1), ...ids.slice(0, Math.max(i, 0))].find(x => x !== id && !S.answered.some(y => y.id === x));
};

// ---- The graph -------------------------------------------------------------------------------------------------------------------
export const gscope = () => `all:${S.r.ws ?? ''}:${S.gfilter}${S.gnest ? ':nest' : ''}`;

// ---- Lessons -----------------------------------------------------------------------------------------------------------
export const lessonList = () => lessonOrder(S.lessons, { tab: S.ltab, scope: S.lscope });
// A lesson's sources are run ids: name each by its ticket and open that ticket.
export const runOf = id => {
  const r = S.runs.find(x => String(x.id) === String(id)); if (!r) return null;
  const t = S.tv?.find(x => x.id === r.ticket);
  return { ticket: r.ticket, title: t?.title ?? null, at: r.ended ?? r.started ?? null, href: t?.parent ? makeHash({ view: 'outcomes', id: t.parent, tab: 'tickets', ticket: t.id }) : null };
};

// ---- The order of a list on the page, from the model (the keys step through these) ----------------------------------------------
// The same groups the views draw: model/lists.js TICKET_GROUPS (the Tickets tab) and railGroups (the rail).
export const ticketRows = (o, filter = S.tfilter) => (o?.kids ?? []).filter(TICKET_GROUPS[filter] ?? TICKET_GROUPS.all).map(t => t.id);
export function railOrder(outs, { q = S.railQ, showDone = S.railDone, sel = S.r.id } = {}) {
  const g = railGroups(outs, { q, showDone, sel, byOut: viewModel().outById });
  return [...g.live, ...g.one, ...g.on, ...g.doneShown].map(o => o.id);
}
