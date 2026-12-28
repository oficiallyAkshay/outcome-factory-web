// The markdown card of a question that carries a versioned file: what changed since the version the owner read, shown whole or as
// changes. Pure. The engine sends the card only while its `cards.reviews` setting is on (body.card), and the changes as `since` on the
// file's attachment (docs/api.md, "What changed in a file since the version read"). Anything this cannot draw gives null, and the
// question then shows in its plain form.
import { options, documents, planGroups, fileKind } from './questions.js';

export const FIRST_CHANGES = 5; // the changes shown before the button for the rest

const YES = /^(yes|approve|approved|ok|okay|go ahead|looks good|accept)\b/i;
const NO = /^(no|reject|refuse|not yet|change|decline)\b/i;
// A question with no choices, or with only yes and no (or their words), is answered by the card's buttons; any other choice stays as the question made it.
export const yesNoOnly = q => options(q).every(o => YES.test(String(o.label).trim()) || NO.test(String(o.label).trim()));
export const yesKey = q => options(q).find(o => YES.test(String(o.label).trim()) && !o.other)?.key ?? null;
export const noKey = q => options(q).find(o => NO.test(String(o.label).trim()) && !o.other)?.key ?? null;

const clean = c => ({ status: ['added', 'changed', 'moved'].includes(c?.status) ? c.status : 'changed', kind: String(c?.kind ?? ''), heading: String(c?.heading ?? ''),
  text: String(c?.text ?? ''), ...(c?.old != null ? { old: String(c.old) } : {}), ...(c?.from != null ? { from: String(c.from) } : {}) });

// history: the ticket's other question bodies (they hold the earlier versions and their dates).
export function fileCardOf(q, { api = '', history = [] } = {}) {
  if (!q?.body?.card) return null;
  const raw = (q.body.attachments ?? []).find(a => fileKind(a) === 'document' && a.version && !a.notes && a.since && typeof a.since === 'object');
  if (!raw) return null;
  const doc = documents(q, api).find(d => d.hash === String(raw.hash));
  if (!doc) return null;
  const s = raw.since, group = planGroups(q, api, history).find(g => g.hash === doc.hash);
  const whole = s.whole === 'first' || s.whole === 'most' ? s.whole : null;
  const from = Number(s.from) || null;
  if (!whole && !from) return null;
  const changes = whole ? [] : (Array.isArray(s.changes) ? s.changes : []).map(clean);
  const removed = whole ? [] : (Array.isArray(s.removed) ? s.removed : []).map(r => ({ heading: String(r?.heading ?? ''), kind: String(r?.kind ?? ''), text: String(r?.old ?? r?.text ?? '') }));
  const read = from && group?.earlier.find(e => e.version === from);
  return { doc, name: doc.name, hash: doc.hash, version: doc.version, whole, from, readDate: read?.date || '', changes, removed, total: changes.length + removed.length,
    yesNo: yesNoOnly(q), yes: yesKey(q), no: noKey(q) };
}
