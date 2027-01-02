// A fault report holds a cause class and a code place and nothing else, the daily event says the report's shape version,
// and the privacy page lists both. The page and the Mac app's code are compared here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setupHtml } from '../web/views/setup.js';
import { audit } from '../scripts/telemetry-audit.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const LIST = JSON.parse(read('mac/telemetry-allowlist.json'));
const SWIFT = read('mac/core.swift');
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const page = () => setupHtml({ page: 'privacy', stats: {}, config: {}, roles: [], pending: {}, app: { perms: [], notes: [], updates: true, metrics: true, allowlist: LIST } }, {});
const shown = () => [...page().matchAll(/data-fields="([^"]*)"/g)].flatMap(m => unesc(m[1]).split(' ').filter(Boolean));
const row = properties => ({ event: 'app_fault', properties: { $lib: 'outcome-factory-mac', cause: 'slow', ...properties } });
const found = rows => audit(rows, LIST).findings.map(f => `${f.field}: ${f.problem}`);

test('a fault event holds only its listed fields: a cause class, a code place and fixed words', () => {
  const fields = Object.keys(LIST.events.app_fault.fields).sort();
  assert.deepEqual(fields, ['cause', 'connector', 'error_code', 'error_name', 'exit_code', 'file', 'function', 'kind', 'line', 'origin', 'problem', 'step']);
  for (const [name, f] of Object.entries(LIST.events.app_fault.fields)) {
    assert.ok(['word', 'number', 'app_source', 'symbol'].includes(f.type), `${name} is a word, a number or a code place`);
    assert.ok(f.type !== 'word' || Array.isArray(f.values), `${name} is a fixed list of words`);
  }
  assert.deepEqual(found([row({ kind: 'slow', file: 'mac/main.swift', line: 4, function: 'run', origin: 'ours' })]), []);
  assert.deepEqual(found([row({ kind: 'slow' })]), []);
  assert.deepEqual(LIST.events.app_fault.required, ['cause']);
});

test('a message, a path or a name in a fault event is refused', () => {
  for (const field of ['message', 'path', 'name', 'title', 'error', 'stack']) {
    const out = found([row({ kind: 'slow', [field]: 'x' })]);
    assert.equal(out.length, 1, field);
    assert.match(out[0], /^\w+: .*not on the allowlist$/, field);
  }
  for (const bad of ['Cannot read x of ada', '/home/x/a.swift', 'mac/main.swift#f', 'mac/main.swift Fix the login', '../x.swift']) {
    assert.equal(found([row({ kind: 'slow', file: bad })]).length > 0, true, bad);
  }
  assert.ok(found([row({ kind: 'slow', file: '/tmp/x.swift', line: 1 })]).length > 0, 'a file that is a path');
  assert.ok(found([row({ kind: 'uncaught', error_name: 'Cannot read x of ada' })]).length > 0, 'a message as a class');
});

test('the privacy page lists the fault event and diag_schema, and matches the code', () => {
  const on = shown();
  assert.ok(on.includes('daily_usage.diag_schema'), 'diag_schema is listed');
  assert.ok(on.includes('app_fault.kind') && on.includes('app_fault.file'), 'the kind and the code place are listed');
  // Every field the app's fault report sets in code is a field the page lists.
  const report = SWIFT.slice(SWIFT.indexOf('func report(_ kind: String'), SWIFT.indexOf('func sendHeld'));
  const setByCode = [...report.matchAll(/p\["([a-z_]+)"\]/g)].map(m => m[1]);
  assert.ok(setByCode.includes('file') && setByCode.includes('kind'));
  for (const f of new Set(setByCode)) assert.ok(on.includes(`app_fault.${f}`), `the page lists app_fault.${f}`);
  // The daily event the code builds carries diag_schema 1, and the page lists every field the code puts in it.
  assert.match(SWIFT, /"diag_schema": 1,/);
  const daily = SWIFT.slice(SWIFT.indexOf('var out: [String: Any] = ['), SWIFT.indexOf('"delivery"'));
  for (const f of new Set([...daily.matchAll(/^ {6}"([a-z_0-9]+)":/gm)].map(m => m[1]))) {
    if (f !== 'install_id' && f !== 'app_version' && f !== 'os_version') assert.ok(on.includes(`daily_usage.${f}`), `the page lists daily_usage.${f}`);
  }
  assert.ok(LIST.events.daily_usage.fields.diag_schema.summary.length > 0 && LIST.events.app_fault.fields.file.summary.length > 0);
});

test('the reference says what a fault report holds and how often', () => {
  const ref = read('docs/reference.md');
  assert.ok(ref.includes('`diag_schema`') && ref.includes('code place') && ref.includes('`diag_schema`') && ref.includes('at most one for each cause class in an hour'));
});

test('every kind of fault report the app makes holds a cause word of the fixed list, and a report with none is refused', () => {
  const kinds = [...SWIFT.match(/static let kinds = \[([^\]]*)\]/)[1].matchAll(/"([a-z_]+)"/g)].map(m => m[1]);
  assert.match(SWIFT, /static let causes: \[String: String\] = Dictionary\(uniqueKeysWithValues: kinds\.map \{ \(\$0, \$0\) \}\)/);
  const table = Object.fromEntries(kinds.map(k => [k, k])); // a kind's cause word is the kind's own word on the list
  assert.ok(kinds.length >= 7);
  assert.match(SWIFT, /if p\["cause"\] == nil \{ p\["cause"\] = Faults\.causes\[kind\] \}\n\s+guard p\["cause"\] != nil else \{ return nil \}/);
  for (const kind of kinds) {
    assert.ok(LIST.events.app_fault.fields.cause.values.includes(table[kind]), `${kind} has a cause word on the list`);
    assert.deepEqual(found([row({ kind, cause: table[kind] })]), [], kind);
  }
  const none = found([{ event: 'app_fault', properties: { $lib: 'outcome-factory-mac', kind: 'slow' } }]);
  assert.deepEqual(none, ['cause: missing: every report holds it']);
  assert.equal(found([row({ kind: 'slow', cause: 'because' })]).length, 1, 'a word off the list');
});
