// The work the factory filed itself while it judged an outcome: fixes from a review of its Done-when lines and from a check of its proofs.
// Pure: data in, data out. The engine marks a ticket it filed (role `engine`) but the list does not say what filed it. A review or a proof
// check runs on the outcome itself, so its fixes are the marked tickets created under that outcome while the run was going. A part a build
// left undone or a fault it found is filed by that build, and is not judging.
import { HOURS } from './home-plan.js';
const BUILD = t => /^Build what \S+ left undone/.test(t.title ?? '') || /^Found by [A-Z]+-\d+/m.test(t.body ?? '') || /^Revert: /.test(t.title ?? '');
const SLACK = 5000; // a ticket is written just as its run ends

// runs: [started, ended or null, ticket, job]. Answers { review, proof, open } in agent-hours filed over the last `hours`, and n tickets.
export function selfFiled(tickets, runs, now, hours = 168) {
  const from = now - hours * 36e5, by = new Map(), out = { review: 0, proof: 0, open: 0, n: 0, hours };
  for (const r of runs) if (r[3] === 'review' || r[3] === 'proof-check') (by.get(r[2]) ?? by.set(r[2], []).get(r[2])).push(r);
  for (const t of tickets) {
    if (!(t.created >= from) || !t.parent || t.intent === 'cancelled' || !t.roles?.includes('engine') || BUILD(t)) continue;
    const run = (by.get(t.parent) ?? []).filter(r => r[0] <= t.created && (r[1] ?? now) + SLACK >= t.created).sort((a, b) => b[0] - a[0])[0]; if (!run) continue;
    const h = HOURS[t.job] ?? HOURS.build; out[run[3] === 'review' ? 'review' : 'proof'] += h; out.n++; if (t.stage !== 'done') out.open += h;
  }
  return out;
}
