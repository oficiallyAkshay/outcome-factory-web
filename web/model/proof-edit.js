// The proof editor's pure parts: the engine's refusal sorted by field, and how an edit loosens a proof. The draft, the preview and the
// words are model/proof-draft.js and model/proof-preview.js. The engine is the one judge of a proof: a save sends the proof as it is
// typed (a number that is not one goes as its text), and the engine names each fault.

// The top fields of a proof, in the form's order.
export const FIELDS = ['target', 'window', 'trigger', 'source', 'readOn', 'measure'];

// ---- The engine's refusal, by field ----
// The faults of a refused save (the engine's { error, code, details }), each beside the field it names: { target: [..], window: [..],
// trigger, source, readOn, save: [..] }, each fault { sub, reason }. A detail names its faults "field.sub: reason; ..." (the engine's
// faultText) after a "proofs[0]: line 1 proof is refused: " lead, or, for a loosening, "line 1: the target ...". A fault that names
// no field goes to `save`, under the buttons.
const TOP = new RegExp(`^(${FIELDS.join('|')})(?:\\.([A-Za-z]+))?: `);
export function faultsOf(err) {
  const out = {}, add = (k, f) => { (out[k] ??= []).push(f); return f; };
  const details = Array.isArray(err?.details) && err.details.length ? err.details : [err?.message || err?.error || 'the engine refused the proof'];
  for (const raw of details) {
    const text = String(raw).replace(/^proofs\[\d+\]: line \S+ proof is refused: /, '').replace(/^line \S+: /, '');
    let last = null;
    for (const part of text.split('; ')) {
      const m = TOP.exec(part), loose = /^the (target|window)\b/.exec(part)?.[1];
      if (m) last = add(m[1], { sub: m[2] ?? null, reason: part.slice(m[0].length) });
      else if (loose) last = add(loose, { sub: null, reason: part });
      else if (last) last.reason += `; ${part}`;
      else last = add('save', { sub: null, reason: part });
    }
  }
  return out;
}

// ---- How an edit loosens a proof (only the person using the app loosens one: the card says so) ----
const PASS = { '=': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };
const meets = (t, v) => (t === 'yes' ? v === true : typeof v === 'number' && !!PASS[t?.comparison]?.(v, t.number));
const MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };
const spanMs = w => (w && Number.isFinite(w.count) ? w.count * (MS[w.unit] ?? 0) : 0);
// { target, window }: true for each that the new proof makes easier to meet than the old one (the engine's loosenings).
export function loosens(was, now) {
  const out = { target: false, window: false };
  if (!was || !now) return out;
  const a = was.target, b = now.target;
  if (a !== undefined && b !== undefined && JSON.stringify(a) !== JSON.stringify(b)) {
    if (a === 'yes' || b === 'yes' || a?.unit !== b?.unit) out.target = true;
    else if (Number.isFinite(a.number) && Number.isFinite(b.number)) {
      const lo = Math.min(a.number, b.number), hi = Math.max(a.number, b.number), d = hi > lo ? (hi - lo) / 2 : 1;
      out.target = [lo - d, lo, lo + d, hi, hi + d].some(v => meets(b, v) && !meets(a, v));
    }
  }
  if (was.window && 'window' in now && (!now.window || spanMs(now.window) < spanMs(was.window))) out.window = true;
  return out;
}
// The step panel's Proof tab words a clock in the reader's own time zone too (card/step-edits.js, model/step-panel.js).
export { toLocal } from './proof-draft.js';
