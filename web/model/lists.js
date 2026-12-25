// The order and groups of the page's lists, which the views draw and the keys step through: the rail's groups, the Tickets
// tab's filter groups, j/k through a list. Pure.
import { isMoving } from './tree.js';

// j/k through a list of ids.
export function step(ids, id, by) {
  if (!ids.length) return null;
  const i = ids.indexOf(id);
  return ids[i < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, i + by))];
}

// Where `id` stands in a list: { n, of }, or null when it is not in it.
export const posOf = (ids, id) => (ids.includes(id) ? { n: ids.indexOf(id) + 1, of: ids.length } : null);

// The Tickets tab's filter groups; the keys step through the same rows (core/model.js ticketRows).
export const TICKET_GROUPS = {
  all: () => true, needs: t => t.stage === 'waiting', running: t => ['running', 'held'].includes(t.stage), next: t => ['new', 'ready'].includes(t.stage),
  done: t => t.stage === 'done', stopped: t => t.stage === 'stopped',
};

// The rail's groups, in the order it lists them: running, open, ongoing, then the reached ones (folded behind a count unless shown or searched;
// the open one stays). A search matches the outcome or its tickets (id or title), so a ticket number finds its outcome.
// railHtml draws these and the keys step through them (core/model.js railOrder).
export function railGroups(outs, { q = '', showDone = false, sel = null, byOut = {} } = {}) {
  const ql = String(q ?? '').trim().toLowerCase();
  let list = outs ?? [];
  if (ql) list = list.filter(o => [o, ...o.kids].some(t => `${t.title ?? ''} ${t.id}`.toLowerCase().includes(ql)));
  const open = o => !o.ongoing && !o.reached;
  const live = list.filter(o => open(o) && isMoving(o, { byOut })), one = list.filter(o => open(o) && !isMoving(o, { byOut }));
  const on = list.filter(o => o.ongoing), done = list.filter(o => o.reached);
  const doneOpen = !!(showDone || ql);
  return { list, ql, live, one, on, done, doneOpen, doneShown: doneOpen ? done : done.filter(o => o.id === sel) };
}
