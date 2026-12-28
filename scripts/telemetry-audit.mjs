// Audit the Outcome Factory events already stored in PostHog against the telemetry allowlist, field by field.
// Only events whose $lib is the Mac app's or the engine's are read; nothing else in the project is touched.
// The output names the event, the field, the problem and how many stored events hold it: never a value.
//
//   POSTHOG_PERSONAL_API_KEY=... POSTHOG_PROJECT_ID=... node scripts/telemetry-audit.mjs   read the events live (read-only query)
//   node scripts/telemetry-audit.mjs --from <file.jsonl>                      read rows saved earlier
//
// A row is {event, properties, person?, count?}: `person` is the stored person profile ({id, properties}) or null,
// `count` how many stored events hold exactly this row (1 when left out). Exit code 1 when anything is found.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';

export const LIBS = ['outcome-factory-mac', 'outcome-factory-engine'];

// A field whose name says it holds a person, a place on disk, a repository or free text.
const PERSONAL_NAME = /(^|_)(name|email|e_mail|user|username|path|dir|file|home|repo|repository|title|message|body|text|url|host|ip)(_|$)|^\$geoip_|^\$set|^\$ip$|^\$current_url$|^\$host$|^\$pathname$/i;
// A string that holds a path, an email, an address or words: the same test the Mac app and the engine run before sending.
const PERSONAL_VALUE = /[\s/\\@~:]/;

// A file of our own code and a function name: the same patterns the Mac app checks a fault report against.
const SOURCE = /^[a-z][a-z0-9_-]*(\/[A-Za-z0-9][A-Za-z0-9_-]*)*\.(swift|js|mjs)$/;
// A cause class: a code place and a kind, `<file>#<function>:<kind>` or `unplaced:<kind>`.
const FAULT_CLASS = /^(unplaced|[a-z][a-z0-9_-]*(\/[A-Za-z0-9][A-Za-z0-9_-]*)*\.(swift|js|mjs)#[A-Za-z_$][A-Za-z0-9_$.]*):[a-z_]{2,20}$/;
const SYMBOL = /^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)*$/;

const NIL_PERSON = /^0{8}-0{4}-0{4}-0{4}-0{12}$/;

/** True when a stored person profile exists for the row. */
export function hasPerson(person) {
  if (!person) return false;
  const props = person.properties && typeof person.properties === 'object' ? Object.keys(person.properties) : [];
  return Boolean(person.id && !NIL_PERSON.test(String(person.id))) || props.length > 0;
}

function typeProblem(v, f) {
  switch (f.type) {
    case 'source': case 'app_source': return typeof v === 'string' && v.length <= 120 && SOURCE.test(v) ? null : 'not a file of our own code';
    case 'fault_class': return typeof v === 'string' && v.length <= 220 && FAULT_CLASS.test(v) ? null : 'not a cause class';
    case 'symbol': return typeof v === 'string' && v.length <= 80 && SYMBOL.test(v) ? null : 'not a function name';
    case 'number': return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? null : 'not a number zero or above';
    case 'boolean': return typeof v === 'boolean' ? null : 'not true or false';
    case 'word': return typeof v === 'string' ? null : 'not one of its listed words';
    case 'version': return typeof v === 'string' && /^\d+(\.\d+){0,3}$/.test(v) ? null : 'not a version';
    case 'null': return v === null ? null : 'not empty';
    case 'counts': case 'group': return v && typeof v === 'object' && !Array.isArray(v) ? null : `not a ${f.type === 'group' ? 'group' : 'set of counts'}`;
    default: return 'has an unknown type';
  }
}

// Every problem of one value under one allowlist field, as [path, problem] pairs.
function check(v, f, at, out) {
  if (typeof v === 'string' && !['source', 'app_source', 'fault_class'].includes(f?.type) && PERSONAL_VALUE.test(v)) out.push([at, 'value holds a path, an email or words']);
  if (!f) {
    out.push([at, PERSONAL_NAME.test(at.split('.').pop()) ? 'personal field, not on the allowlist' : 'not on the allowlist']);
    return;
  }
  if (at === '$ip' && v !== null) { out.push([at, 'a network address is stored']); return; }
  const t = typeProblem(v, f);
  if (t) { out.push([at, t]); return; }
  if (f.values && !f.values.some(x => x === v)) out.push([at, 'not one of its listed words']);
  if (f.type === 'counts') for (const [k, n] of Object.entries(v)) check(n, (f.keys ?? []).includes(k) ? { type: 'number' } : null, `${at}.${k}`, out);
  if (f.type === 'group') for (const [k, x] of Object.entries(v)) check(x, f.fields?.[k], `${at}.${k}`, out);
}

/** The findings of stored rows against the allowlist: [{event, field, problem, count}], no values. */
export function audit(rows, allowlist) {
  const found = new Map();
  const add = (event, field, problem, n) => {
    const k = `${event}\0${field}\0${problem}`;
    const was = found.get(k);
    if (was) was.count += n; else found.set(k, { event, field, problem, count: n });
  };
  let events = 0;
  for (const row of rows) {
    const n = row.count ?? 1, name = row.event, props = row.properties ?? {};
    events += n;
    if (!LIBS.includes(props.$lib)) continue;
    if (hasPerson(row.person)) add(name, '(person profile)', 'a person profile is stored', n);
    const def = allowlist.events[name];
    if (!def) { add(name, '(event)', 'event not on the allowlist', n); continue; }
    const out = [];
    for (const [k, v] of Object.entries(props)) check(v, def.fields[k] ?? allowlist.common[k], k, out);
    for (const [field, problem] of out) add(name, field, problem, n);
  }
  return { events, findings: [...found.values()].sort((a, b) => a.event.localeCompare(b.event) || a.field.localeCompare(b.field)) };
}

/** The report text: one table row per finding (event, field, problem, count), never a stored value. */
export function report({ events, findings }) {
  const head = `Outcome Factory events checked: ${events}. Findings: ${findings.length}.`;
  if (!findings.length) return `${head}\n`;
  return [head, '', '| Event | Field | Problem | Events |', '|---|---|---|---|',
    ...findings.map(f => `| ${f.event} | ${f.field} | ${f.problem} | ${f.count} |`), ''].join('\n');
}

// HogQL for the live read: only the two Outcome Factory libraries, with the stored person profile if one exists.
export const QUERY = `SELECT e.event, e.properties, p.id, p.properties FROM events e LEFT JOIN persons p ON p.id = e.person_id
WHERE e.properties.$lib IN (${LIBS.map(l => `'${l}'`).join(', ')}) ORDER BY e.timestamp, e.uuid LIMIT {limit} OFFSET {offset}`;

const parse = v => (typeof v === 'string' ? (v ? JSON.parse(v) : null) : v);

/** Every stored Outcome Factory event, read with PostHog's query API (read-only), page by page. */
export async function fetchRows({ key, project, host = 'https://us.posthog.com', page = 1000, fetch = globalThis.fetch }) {
  const rows = [];
  for (let offset = 0; ; offset += page) {
    const r = await fetch(`${host}/api/projects/${project}/query/`, {
      method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query: QUERY.replace('{limit}', page).replace('{offset}', offset) } }),
    });
    if (!r.ok) throw new Error(`PostHog answered ${r.status}`);
    const { results = [] } = await r.json();
    for (const [event, props, pid, pprops] of results) rows.push({ event, properties: parse(props), person: { id: pid, properties: parse(pprops) } });
    if (results.length < page) return rows;
  }
}

async function main(argv) {
  const arg = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const allowFile = arg('--allowlist') ?? fileURLToPath(new URL('../mac/telemetry-allowlist.json', import.meta.url));
  const allowlist = JSON.parse(readFileSync(allowFile, 'utf8'));
  const from = arg('--from');
  const rows = from
    ? readFileSync(from, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l))
    : await fetchRows({ key: process.env.POSTHOG_PERSONAL_API_KEY, project: arg('--project') ?? process.env.POSTHOG_PROJECT_ID,
      host: process.env.POSTHOG_API_HOST });
  const result = audit(rows, allowlist);
  process.stdout.write(report(result));
  return result.findings.length ? 1 : 0;
}

if (isMain(import.meta.url)) {
  if (!process.argv.includes('--from') && !(process.env.POSTHOG_PERSONAL_API_KEY && (process.argv.includes('--project') || process.env.POSTHOG_PROJECT_ID))) {
    console.error('Set POSTHOG_PERSONAL_API_KEY (a read-only personal key) and POSTHOG_PROJECT_ID, or pass --from <rows.jsonl>.');
    process.exit(2);
  }
  main(process.argv.slice(2)).then(code => process.exit(code), e => { console.error(e.message); process.exit(2); });
}
