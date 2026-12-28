// An outcome's activity: entries and runs as one feed, newest first, grouped by day. Pure (the time comes in as `now`).
import { duration, dayLabel } from './words.js';
import { unlink } from './text.js';
import { stopWhy, stateOf } from './runs.js';

const KIND = { question: 'Asked', answer: 'Answered', finding: 'Learned', proof: 'Shipped', note: 'Note', plan: 'Planned', stage: 'Moved', instruction: 'Note', reply: 'Reply' };

const FILTERS = { all: null, decisions: ['Asked', 'Answered'], shipped: ['Shipped'], learned: ['Learned'], runs: ['Started', 'Finished', 'Failed', 'Stopped'] };

// Entries and runs of an outcome's tickets as one feed, newest first, grouped by day.
export function activity(details, runs, { now, filter = 'all' } = {}) {
  const items = [];
  for (const [id, d] of Object.entries(details)) for (const e of d?.entries ?? []) {
    if (!e.at) continue;
    const text = e.body?.text ?? e.body?.summary ?? e.body?.title ?? (e.kind === 'stage' ? `${id} moved to ${e.body?.stage ?? e.body?.to ?? 'a new stage'}` : '');
    if (!String(text).trim()) continue; // an entry with nothing to say (a bare proof link, say) is not a feed line
    items.push({ at: e.at, kind: KIND[e.kind] ?? e.kind, who: e.kind === 'answer' || e.source === 'ui' ? 'You' : 'Outcome Factory', ticket: id, text: unlink(text), media: e.body?.images ?? [] });
  }
  for (const r of runs) {
    items.push({ at: r.started, kind: 'Started', who: 'Outcome Factory', ticket: r.ticket, text: `${r.ticket} started in ${r.lane ?? 'a lane'}` });
    // A run that ends 'waiting' stopped to ask a question; that is a pause, not a failure. A run the engine withdrew (it took
    // the slot back) is stopped, with why: no failure either.
    if (!r.ended) continue;
    const [word, , group] = stateOf(r);
    const end = group === 'stopped' ? ['Stopped', 'stopped', `: ${stopWhy(r, details[r.ticket]?.entries)}`]
      : group === 'finished' ? ['Finished', 'finished'] : group === 'paused' ? ['Paused', 'paused for a question'] : ['Failed', word.toLowerCase()];
    items.push({ at: r.ended, kind: end[0], who: 'Outcome Factory', ticket: r.ticket, text: `${r.ticket} ${end[1]} after ${duration(r.ended - r.started)}${end[2] ?? ''}` });
  }
  const keep = FILTERS[filter];
  const list = items.filter(i => !keep || keep.includes(i.kind)).sort((a, b) => b.at - a.at);
  const days = [];
  for (const i of list) {
    const label = dayLabel(i.at, now);
    if (days.at(-1)?.label !== label) days.push({ label, at: i.at, items: [] });
    days.at(-1).items.push(i);
  }
  return days;
}
