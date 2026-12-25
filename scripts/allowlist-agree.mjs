// Fails when the Mac app's telemetry allowlist (mac/telemetry-allowlist.json) holds something the engine's does not: the
// release bundles the engine's list, so an event, a field or a word the app sends that the engine's list lacks (or defines
// otherwise) would be refused in the field. What only the engine's list holds never fails: the engine adds events freely.
// An event only the app lists (its own app_fault, say) is kept: the app bundles its own list beside the engine's for those.
// Usage (mac/test.sh): node scripts/allowlist-agree.mjs <engine's telemetry-allowlist.json> <the app's copy>
import { readFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

// Key order does not count: two lists that hold the same things agree.
const canon = v => (v && typeof v === 'object' ? (Array.isArray(v) ? v.map(canon) : Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])]))) : v);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

// What the app's list holds that the engine's does not, one name per line; none when the engine's covers it.
export function disagreements(engine, app) {
  const out = [];
  for (const part of ['version', 'shown']) {
    if (engine[part] !== undefined && app[part] !== undefined && !same(engine[part], app[part])) out.push(part);
  }
  for (const part of ['types', 'common']) {
    for (const k of Object.keys(app[part] ?? {})) if (engine[part]?.[k] === undefined || !same(engine[part][k], app[part][k])) out.push(`${part}.${k}`);
  }
  for (const [name, ev] of Object.entries(app.events ?? {})) {
    const eng = engine.events?.[name];
    if (eng === undefined || ev.sender === 'app') continue; // the app's own events are kept: it bundles its own list for them
    for (const k of Object.keys(ev)) if (k !== 'fields' && !same(eng[k], ev[k])) out.push(`events.${name}.${k}`);
    for (const f of Object.keys(ev.fields ?? {})) if (eng.fields?.[f] === undefined || !same(eng.fields[f], ev.fields[f])) out.push(`events.${name}.${f}`);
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
