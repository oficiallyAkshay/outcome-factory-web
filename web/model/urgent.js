// Urgent fixes: the tickets the engine starts before every other ready ticket, in any lane (tracker priority 1).
// Every look reads this one answer and keeps no list of its own: which ready or running tickets are Urgent, which tickets each went
// ahead of, the slots in use, and when the rest resumes. Pure: tickets and the run order in, one plain object out.
import { runOrder } from './tickets.js';
import { rowOf, slotSum } from './lanes.js';
import { natural } from './text.js';

const FIFTEEN_MIN = 15 * 6e4;
// An Urgent ticket the engine takes now or next: ready or running, with a job, open, and under no stop sign.
const opens = (t, by) => {
  if (t.priority !== 1 || !['ready', 'running'].includes(t.stage) || ['cancelled', 'outcome'].includes(t.intent) || !t.job) return false;
  for (let x = t, i = 0; x && i < 20; x = by.get(x.parent), i++) if (x.signed) return false;
  return true;
};

// tickets: the page's ticket list. after: the run order now (runOrder). laneCfg: the engine's lanes. stats: GET /api/stats.
// typicalMs: the typical run of one ticket. Null when no fix runs, so a view draws nothing of the look.
export function urgentFixes(tickets = [], { after = null, next = [], laneCfg = null, stats = null, typicalMs = null } = {}) {
  const by = new Map(tickets.map(t => [t.id, t]));
  const fixTickets = tickets.filter(t => opens(t, by));
  if (!fixTickets.length) return null;
  const top = t => { let x = t; for (let i = 0; x.parent && by.has(x.parent) && i < 20; i++) x = by.get(x.parent); return x; };
  const streamOf = t => { const l = top(t).lane ?? t.lane ?? null; return laneCfg?.lanes?.length ? rowOf(laneCfg, { lane: l }) : l; };
  // The order with no Urgent ticket: what each fix went ahead of is who stood before it then and stands after it now.
  const now = after ?? runOrder(tickets, next, laneCfg);
  const plain = runOrder(tickets.map(t => (t.priority === 1 ? { ...t, priority: 0 } : t)), next, laneCfg);
  const ids = new Set(fixTickets.map(t => t.id));
  const fixes = fixTickets.map(t => {
    const stream = streamOf(t);
    const jumped = t.stage === 'running' || plain[t.id] == null || now[t.id] == null ? []
      : Object.keys(plain).filter(o => !ids.has(o) && plain[o] < plain[t.id] && now[o] > now[t.id] && streamOf(by.get(o)) === stream)
        .sort((a, b) => plain[a] - plain[b]);
    return { id: t.id, title: t.title ?? t.id, stage: t.stage, stream, outcome: top(t).id, jumped };
  }).sort((a, b) => (a.stage === 'running') !== (b.stage === 'running') ? (a.stage === 'running' ? -1 : 1) : natural(a.id, b.id));
  const running = fixes.filter(f => f.stage === 'running').length, ready = fixes.length - running;
  const total = slotSum(stats?.slots) ?? null, used = stats?.slots?.used ?? 0;
  const pushed = new Set(fixes.flatMap(f => f.jumped));
  // The rest resumes when the fixes still to start have each had a slot, a typical run long (one at a time when no slot count is known).
  const resumeMs = ready ? Math.ceil(ready / Math.max(1, total ?? 1)) * (typicalMs || FIFTEEN_MIN) : 0;
  return { fixes, count: fixes.length, running, ready, pushedBack: pushed.size, resumeMs, slots: { used, total }, streams: [...new Set(fixes.map(f => f.stream))] };
}

// The sentences every look says. `fixesWord`: "1 urgent fix", "5 urgent fixes".
export const fixesWord = n => (n === 1 ? '1 urgent fix' : `${n} urgent fixes`);
export const ticketsWord = n => (n === 1 ? '1 ticket' : `${n} tickets`);
