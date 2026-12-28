// A closed outcome nobody has open keeps what the page counts from its history (when it began, moved, stopped or asked, by entry kind, time
// and key) and not the words of each entry: a board with hundreds of closed outcomes held every word of every one of them. Opening it reads it whole again.
const KEEP_BODY = ['stage', 'to', 'run'];
const slimEntry = e => (e.kind === 'question' || e.kind === 'answer' || !e.body || typeof e.body !== 'object' ? e : { ...e, body: Object.fromEntries(KEEP_BODY.filter(k => k in e.body).map(k => [k, e.body[k]])) });
export const slimDetail = d => (!d || d.error || d.partial || d.slim || !Array.isArray(d.entries) ? d : { ...d, slim: true, entries: d.entries.map(slimEntry) });
