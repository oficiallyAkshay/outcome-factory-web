// Fails when the Mac app's telemetry allowlist (mac/telemetry-allowlist.json) holds something the engine's does not: the
// release bundles the engine's list, so an event, a field or a word the app sends that the engine's list lacks (or types
// otherwise) would be refused in the field. What only the engine's list holds never fails: the engine adds events and
// words freely. Summaries are prose and never compared.
// Usage (mac/test.sh): node scripts/allowlist-agree.mjs <engine's telemetry-allowlist.json> <the app's copy>
import { readFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

// Summaries and other prose (what a person reads) never count: only what decides whether the engine refuses.
const PROSE = new Set(['summary', 'about', 'never']);
const strip = v => (v && typeof v === 'object' ? (Array.isArray(v) ? v.map(strip) : Object.fromEntries(Object.entries(v).filter(([k]) => !PROSE.has(k)).map(([k, x]) => [k, strip(x)]))) : v);
// Key order does not count: two lists that hold the same things agree.
const canon = v => (v && typeof v === 'object' ? (Array.isArray(v) ? v.map(canon) : Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])]))) : v);
const same = (a, b) => JSON.stringify(canon(strip(a))) === JSON.stringify(canon(strip(b)));
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

// The paths under which the app's field `app` would be refused by the engine's field `eng`: another type, a word or a
// counts key the engine's lacks, a nested field the engine's lacks. More on the engine's side passes.
function fieldDiff(eng, app, at) {
  if (!isObj(app) || typeof app.type !== 'string') return same(eng, app) ? [] : [at];
  if (!isObj(eng) || eng.type !== app.type) return [at];
  const out = [];
  if (eng.values !== undefined && (!Array.isArray(app.values) || app.values.some(w => !eng.values.some(x => same(x, w))))) out.push(at);
  if (app.keys !== undefined && (!Array.isArray(eng.keys) || app.keys.some(k => !eng.keys.includes(k)))) out.push(at);
  for (const [k, f] of Object.entries(app.fields ?? {})) out.push(...(eng.fields?.[k] === undefined ? [`${at}.${k}`] : fieldDiff(eng.fields[k], f, `${at}.${k}`)));
  return out;
}

// What the app's list holds that the engine's would refuse, one path per entry; none when the engine's covers it.
export function disagreements(engine, app) {
  const out = [];
  for (const part of ['version', 'shown']) {
    if (engine[part] !== undefined && app[part] !== undefined && !same(engine[part], app[part])) out.push(part);
  }
  for (const k of Object.keys(app.types ?? {})) if (engine.types?.[k] === undefined) out.push(`types.${k}`);
  for (const [k, f] of Object.entries(app.common ?? {})) out.push(...(engine.common?.[k] === undefined ? [`common.${k}`] : fieldDiff(engine.common[k], f, `common.${k}`)));
  for (const [name, ev] of Object.entries(app.events ?? {})) {
    const eng = engine.events?.[name];
    if (eng === undefined) { out.push(`events.${name}`); continue; }
    for (const [f, def] of Object.entries(ev.fields ?? {})) out.push(...(eng.fields?.[f] === undefined ? [`events.${name}.${f}`] : fieldDiff(eng.fields[f], def, `events.${name}.${f}`)));
  }
  return out;
}

if (isMain(import.meta.url)) {
  const [engineFile, appFile] = process.argv.slice(2);
  if (!engineFile || !appFile) { console.error('usage: allowlist-agree.mjs <engine allowlist> <app allowlist>'); process.exit(2); }
  const bad = disagreements(JSON.parse(readFileSync(engineFile, 'utf8')), JSON.parse(readFileSync(appFile, 'utf8')));
  if (bad.length) { console.error(`the app's allowlist holds what the engine's does not: ${bad.join(', ')}`); process.exit(1); }
  console.log('the engine allowlist and the app allowlist agree');
}
