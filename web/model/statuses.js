// Settings > Statuses: what each tracker status means to Outcome Factory, and the status each write moves a ticket to.
// Pure: GET /api/statuses in, a draft the page edits, and the overrides Save sends (PUT /api/statuses). Only what differs from
// the defaults (the adapter's defaults and the tracker's categories) is sent, so the config holds the owner's changes alone.

// The engine's meanings, in plain words.
export const MEANS = [['open', 'Open', 'Builds'], ['held', 'Held', 'Waits, never built'], ['closed', 'Done', 'Finished'], ['cancelled', 'Dropped', 'Stopped for good']];
// The writes: when the engine moves a ticket.
export const WRITES = [['ready', 'Ready to start'], ['running', 'Work starts'], ['waiting', 'Waits on you'], ['done', 'Work is done'], ['stopped', 'Work is dropped']];

const ok = v => !!v && Array.isArray(v.statuses) && Array.isArray(v.writes);

// The draft: the meaning of each status and the status of each write, as they are now.
export const statusDraft = v => (ok(v) ? {
  in: Object.fromEntries(v.statuses.map(s => [s.name, s.means ?? null])),
  out: Object.fromEntries(v.writes.map(w => [w.stage, w.status ?? null])),
} : null);

// act: in:<name>:<meaning> | out:<stage>:<status, or empty for none> | reset:<status name or stage>. Changes the draft in place.
export function statusEdit(d, act, v) {
  const [what, a, ...rest] = String(act).split(':'), val = rest.join(':');
  if (what === 'in' && a in d.in && MEANS.some(([k]) => k === val)) d.in[a] = val;
  else if (what === 'out' && a in d.out) d.out[a] = val === '' ? null : val;
  else if (what === 'reset') {
    const s = v?.statuses.find(x => x.name === a), w = v?.writes.find(x => x.stage === a);
    if (s) d.in[a] = s.default; else if (w) d.out[a] = w.default ?? null;
  }
  return d;
}

// The body Save sends: only the meanings and writes that differ from the default. A status nothing maps by default and
// left unmapped sends nothing.
export function statusSave(d, v) {
  const inn = {}, out = {};
  for (const s of v.statuses) if (d.in[s.name] && d.in[s.name] !== s.default) inn[s.name] = d.in[s.name];
  for (const w of v.writes) if (d.out[w.stage] !== (w.default ?? null)) out[w.stage] = d.out[w.stage];
  return { method: 'PUT', path: '/api/statuses', body: { ...(Object.keys(inn).length ? { in: inn } : {}), ...(Object.keys(out).length ? { out } : {}) } };
}
export const statusDirty = (d, v) => !!d && ok(v) && JSON.stringify(statusSave(d, v).body) !== JSON.stringify(statusSave(statusDraft(v), v).body);

// The writes that need the owner: the status they go to fits two or more statuses in a team, and nobody picked one. The engine
// never guesses: it writes nothing there until one is picked. Each ask names the statuses that fit; none is picked for him.
export function statusAsks(d, v) {
  if (!ok(v) || !d) return [];
  return v.writes.flatMap(w => {
    const fits = [...new Set(Object.values(w.fits ?? {}).filter(f => f.length > 1).flat())];
    return fits.length && d.out[w.stage] === w.status ? [{ stage: w.stage, status: w.status, fits }] : [];
  });
}
// A write whose status no team has: nothing is written there.
export const statusMissing = (d, w) => d.out[w.stage] != null && d.out[w.stage] === w.status && Object.values(w.fits ?? {}).length > 0 && Object.values(w.fits).every(f => !f.length);

// The line under Save after a write.
export function statusMsg(error = null) {
  if (!error) return { err: false, text: 'Saved. Outcome Factory uses it now.' };
  if ([404, 405, 501].includes(error.status)) return { err: true, text: 'Could not save: this Outcome Factory cannot map statuses yet.' };
  return { err: true, text: `Could not save: ${String(error.message ?? 'no reason given').replace(/[.\s]+$/, '')}.` };
}
