// Settings > Updates and privacy, Usage sharing: what it says is shared comes from the bundled telemetry allowlist, and the
// exact data is the saved last batch, byte for byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setupHtml } from '../web/views/setup.js';
import { allowlistFields, sharedKinds, lastShare } from '../web/model/sharing.js';

const LIST = JSON.parse(readFileSync(new URL('../mac/telemetry-allowlist.json', import.meta.url), 'utf8'));
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const page = (app, extra = {}) => setupHtml({ page: 'privacy', stats: {}, config: {}, roles: [], pending: {}, app: { perms: [], notes: [], updates: true, metrics: true, version: '0.4.2', ...app }, ...extra });

// A batch as Telemetry.body writes it (sorted keys, no spaces), with characters the page must escape and keep.
const BATCH = '{"api_key":"phc_<&>\\"\'","batch":[{"distinct_id":"0191a8f0-1111-7000-8000-000000000001","event":"daily_usage","properties":{"$geoip_disable":true,"$ip":null,"$lib":"outcome-factory-mac","$process_person_profile":false,"app_version":"0.4.2","is_test":false,"os_version":"15.2","runs_24h":{"total":23},"setup":{"agent":"claude_code","chip":"apple","memory_gb":32,"tracker":"linear"},"tickets":{"by_stage":{"done":69},"total":87},"timings_24h":{"run_median_ms":538000}},"timestamp":"2026-12-12T14:38:05.000Z"},{"distinct_id":"0191a8f0-1111-7000-8000-000000000001","event":"app_fault","properties":{"kind":"crash"},"timestamp":"2026-12-12T14:41:52.000Z"}]}\n';

test('the field list on screen equals the allowlist\'s fields: each field once, under one kind', () => {
  const html = page({ allowlist: LIST });
  const shown = [...html.matchAll(/data-fields="([^"]*)"/g)].flatMap(m => unesc(m[1]).split(' ').filter(Boolean));
  assert.equal(shown.length, new Set(shown).size, 'no field is listed twice');
  assert.deepEqual([...shown].sort(), allowlistFields(LIST).sort());
  assert.ok(shown.length > 40, `the allowlist has its fields (${shown.length})`);
});

test('the kinds, their words and the never line are the allowlist\'s own', () => {
  const html = page({ allowlist: LIST });
  for (const k of LIST.shown.kinds) { assert.ok(html.includes(`<b>${k.title}</b>`), k.title); assert.ok(html.includes(k.summary), k.summary); }
  assert.ok(html.includes(LIST.shown.never));
  const kinds = sharedKinds(LIST);
  assert.ok(kinds.find(k => k.id === 'setup').fields.some(f => f.path === 'daily_usage.setup'), 'setup takes the setup group');
  assert.ok(kinds.find(k => k.id === 'problems').fields.every(f => LIST.events[f.path.split('.')[0]]?.kind === 'error'), 'problems takes only error events');
  assert.ok(!html.includes('What is sent') && !html.includes('showPayload'), 'the old button is gone');
});

test('a field no kind names goes to the first kind, so the list never drops one', () => {
  const list = { ...LIST, events: { ...LIST.events, brand_new: { kind: 'other', summary: 'x', fields: { a: { type: 'number', summary: 'A.' } } } } };
  assert.ok(sharedKinds(list)[0].fields.some(f => f.path === 'brand_new.a'));
});

test('the Settings sample equals the saved last batch byte for byte', () => {
  const html = page({ allowlist: LIST, lastSent: BATCH }, { shareOpen: true });
  const pre = html.match(/<pre class="us-bytes">([\s\S]*?)<\/pre>/);
  assert.ok(pre, 'the exact data is drawn');
  assert.ok(Buffer.from(unesc(pre[1]), 'utf8').equals(Buffer.from(BATCH, 'utf8')));
  assert.ok(html.includes('Hide the exact data') && html.includes('data-act="app:copy"'));
});

test('the last share reads back in plain words, the exact data one click away, and nothing shared says so', () => {
  const now = Date.parse('2026-12-12T20:00:00Z');
  const last = lastShare(BATCH, LIST, now);
  assert.deepEqual(last.lines, { runs: '87 tickets, 69 done. 23 runs today, each about 9 minutes.', setup: 'A Mac with an Apple chip and 32 GB. Linear and Claude Code.', problems: 'The app crashed.' });
  assert.match(last.at, /^Today at /);
  const shut = page({ allowlist: LIST, lastSent: BATCH }, { now });
  assert.ok(shut.includes('Your last share') && shut.includes('See the exact data') && !shut.includes('us-bytes'));
  const empty = page({ allowlist: LIST, lastSent: null });
  assert.ok(empty.includes('Nothing shared yet') && !empty.includes('See the exact data'));
  assert.equal(lastShare('not json', LIST), null);
});

test('the Problems line says what kind of problem it was and where, as in the approved picture', () => {
  const ev = (event, properties) => ({ event, properties, timestamp: '2026-12-12T14:41:52.000Z' });
  const say = (...batch) => lastShare(JSON.stringify({ batch }), LIST).lines.problems;
  assert.equal(say(ev('engine_fault', { kind: 'stuck', file: 'src/runs/watch.mjs', line: 88, function: 'checkProgress' })), 'One run got stuck, in the code that watches runs.');
  assert.equal(say(ev('engine_fault', { kind: 'connect', connector: 'linear' })), 'Linear did not connect.');
  assert.equal(say(ev('app_fault', { kind: 'uncaught', file: 'web/views/home.js' })), 'The app met an error it did not expect, in the code that draws the screens.');
  assert.equal(say(ev('run_failed', { error_kind: 'fatal' }), ev('problem_reported', { kind: 'port' })), 'Two problems: one run ended with an error, and the app showed a problem with the engine.');
  assert.equal(say(ev('app_fault', { kind: 'shown', file: 'web/model/feedback.js' })), 'The app showed an error.', 'a file no place names says nothing about where');
  assert.equal(say(ev('daily_usage', {})), 'No problems.');
  const five = Array.from({ length: 5 }, () => ev('app_fault', { kind: 'slow' }));
  assert.equal(say(...five), 'Five problems. The first: the app was slow.');
});
