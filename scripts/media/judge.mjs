// Reads the rows of a media run against the list of waiting cases. A row is { key, place, result: 'pass'|'fail'|'skipped' }.
// A waiting case that passes is stale (the list cannot go stale), a case not on the list that fails is a fault, and a skipped row is
// never a pass: it is a fault too. A waiting entry names an open ticket id.
// A waiting case names the ticket that fixes it: an id, or the name of its line (a public repository cannot hold a board's ticket id).
export const TICKET = /^([A-Z]{2,5}-\d+|[a-z][a-z0-9]*(-[a-z0-9]+){1,6})$/;

export function judge(rows, waiting = []) {
  const faults = [];
  const on = (key, place) => waiting.find(w => w.key === key && (!w.places || w.places.includes(place)));
  for (const w of waiting) if (!TICKET.test(String(w.ticket ?? ''))) faults.push({ kind: 'no-ticket', key: w.key, why: 'a waiting case names no open ticket' });
  for (const r of rows) {
    const w = on(r.key, r.place);
    if (r.result === 'skipped') faults.push({ kind: 'skipped', key: r.key, place: r.place, why: 'the case did not run' });
    else if (w && r.result === 'pass') faults.push({ kind: 'stale', key: r.key, place: r.place, why: `passes, so ${w.ticket} must take it off the list` });
    else if (!w && r.result === 'fail') faults.push({ kind: 'fail', key: r.key, place: r.place, why: r.why ?? 'the case failed' });
  }
  return faults;
}
