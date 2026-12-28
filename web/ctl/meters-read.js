import { optional } from '../core/api.js';
import { S, invalidate, asleep } from '../core/store.js';
import { KEYS, set as keep } from '../core/persist.js';
import { METERS_MS, METERS_LATE_MS } from '../core/timing.js';
import { history, machineNames } from '../model/meters.js';
import { begin } from './load.js';

// ---- The machine meters -------------------------------------------------------------------------------------------------
// Their own slow clock, apart from the full read: only the graph shows them. Nothing is read while the page is hidden, on another
// view, or with the Meters switch off. An engine without the route answers 404 once and is not asked again (api.optional); a failed read keeps the last figures.
let metersAsked = 0; // when the read under way was sent, 0 with none
export async function readMeters(doc = globalThis.document) {
  if (!S.meterOn || S.r.view !== 'graph' || doc?.visibilityState === 'hidden' || asleep()) return;
  if (metersAsked && Date.now() - metersAsked < METERS_LATE_MS) return; // one read at a time: a slow answer is shown, never overtaken by the next ask
  const asked = metersAsked = Date.now(), current = begin('meters');
  let m;
  try { m = await optional('meters', { poll: true }); } catch { return; } finally { if (metersAsked === asked) metersAsked = 0; }
  if (!current() || (!m && !S.meters)) return;
  S.meters = m; S.meterHist = history(S.meterHist, m);
  const far = machineNames(m)?.remote ?? '';
  if (far !== S.meterRemote) { S.meterRemote = far; keep(KEYS.meterRemote, far); }
  invalidate('meters');
}
export function startMeters() {
  readMeters();
  const t = setInterval(readMeters, METERS_MS);
  t?.unref?.();
  return t;
}
