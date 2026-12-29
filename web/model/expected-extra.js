// The work each workstream will still get: tickets nobody has filed yet, which reviews, proofs and fixes file while an outcome runs.
// One rate for the factory: the later tickets of the outcomes finished over the last `hours`, for each of their Done-when lines. A
// workstream's own rate rests on too few outcomes to be better. A later ticket is one created more than
// an hour after the outcome's first; cancelled ones do not count. Each open line then stands for that many tickets still to come.
// Pure: data in, data out. The board's list gives a finished ticket without its lines, so those come in on their own (facts).
const HOUR = 36e5, LATER = HOUR;
export const MIN_OUTCOMES = 10; // finished outcomes the rate needs; with fewer there is no estimate

const cut = t => t.intent === 'cancelled' || t.stage === 'stopped';
// The outcomes that may have finished since `from`: the ones done and changed since. `updated` also moves on a later edit, so their own
// finish time decides below.
export function maybeFinished(tickets, now, hours = 168) {
  const heads = new Set((tickets ?? []).filter(t => t.parent && t.kind !== 'gate').map(t => t.parent));
  return (tickets ?? []).filter(t => t.stage === 'done' && heads.has(t.id) && t.updated >= now - hours * HOUR).map(t => t.id);
}
// What the estimate needs of one outcome, from its own read (GET /api/tickets/<id>): its count of lines and when its last run ended.
export const factsOf = t => ({ lines: t.lines?.length ?? 0, ended: Math.max(0, ...(t.runs ?? []).map(r => r.ended ?? 0)) || t.updated });
// The engine's own figure (GET /api/throughput `expected`): null, or { perLine, outcomes, by: { stream: { lines, hours } } }.
export const fromEngine = e => e ? { perLine: e.perLine, outcomes: e.outcomes, by: new Map(Object.entries(e.by ?? {})) } : null;
// tickets: GET /api/tickets rows. facts: Map outcome -> factsOf; a finished outcome not in it is left out. ticketHours: the agent-hours one
// ticket takes. Answers { perLine, outcomes, by: Map stream -> { lines, hours } }, or null.
export function expectedExtra(tickets, facts, now, { ticketHours, hours = 168 } = {}) {
  const from = now - hours * HOUR, kids = new Map();
  for (const t of tickets ?? []) if (t.parent && t.kind !== 'gate') (kids.get(t.parent) ?? kids.set(t.parent, []).get(t.parent)).push(t);
  let later = 0, lines = 0, outcomes = 0; const open = new Map();
  for (const t of tickets ?? []) {
    const all = kids.get(t.id); if (!all) continue;
    if (t.stage === 'done') {
      const f = facts?.get(t.id); if (!f || f.ended < from) continue;
      const work = all.filter(k => !kids.has(k.id) && k.job !== 'owner'); if (!work.length) continue;
      const first = Math.min(...work.map(k => k.created));
      later += work.filter(k => k.created > first + LATER && !cut(k)).length; lines += Math.max(1, f.lines); outcomes++;
    } else if (t.intent === 'open' && !cut(t)) open.set(t.lane, (open.get(t.lane) ?? 0) + (t.lines ?? []).filter(l => l.state !== 'met').length);
  }
  if (outcomes < MIN_OUTCOMES || !(ticketHours > 0)) return null;
  const perLine = later / lines;
  return { perLine, outcomes, by: new Map([...open].map(([id, n]) => [id, { lines: n, hours: n * perLine * ticketHours }])) };
}
// Put on what Home draws. plan: the queue played with the expected work in it (model/home-plan.js), which also knows the proofs and what
// waits on a whole outcome's blockers; the engine's figures leave both out, so every figure of a workstream that runs comes from the plan.
// `extra` counts the lines that need no answer first; what a question holds is in that question's hours.
// units: the usage units of the same plan (model/usage-plan.js), so they count the expected work too.
export function withExtra(d, x, plan = null, units = null) {
  if (!d || !plan) return d;
  const at = new Map(plan.streams.map(s => [s.id, s]));
  const streams = d.streams.map(s => {
    const p = at.get(s.id), all = x?.by.get(s.id) ?? null;
    if (!p || p.off) return { ...s, extra: all };
    return { ...s, extra: p.more ? { hours: p.more, lines: p.lines } : null, n: p.n, work: p.work, run: p.filed, soon: p.soon, waits: p.waits, held: p.asks.map(a => ({ from: a.from, hours: a.hours })), hours: p.hours };
  });
  return { ...d, streams, hours: plan.hours, dry: plan.dry, work: plan.work, freed: plan.freed, freedMore: plan.freedMore ?? 0, add: plan.add, ...(units ? { unitsPlan: units } : {}),
    ...(x ? { extra: { perLine: x.perLine, outcomes: x.outcomes, hours: streams.reduce((n, s) => n + (s.paused ? 0 : s.extra?.hours ?? 0), 0) } } : {}) };
}
