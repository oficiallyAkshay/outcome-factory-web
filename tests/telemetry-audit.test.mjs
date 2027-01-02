// The PostHog audit checks each stored Outcome Factory event, field by field, against the allowlist, and reports
// the event, the field, the problem and a count: never a stored value.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { audit, report, fetchRows, QUERY, LIBS } from '../scripts/telemetry-audit.mjs';

const list = JSON.parse(readFileSync(new URL('../mac/telemetry-allowlist.json', import.meta.url), 'utf8'));
const base = { $lib: 'outcome-factory-mac', $geoip_disable: true, $process_person_profile: false, app_version: '0.21.0', os_version: '27.0.1' };
const row = (event, props = {}, extra = {}) => ({ event, properties: { ...base, ...props }, person: null, ...extra });
const fields = r => r.findings.map(f => `${f.event} ${f.field}: ${f.problem} x${f.count}`);

test('events with only allowlisted fields and values give no finding', () => {
  const r = audit([row('app_opened'), row('onboarding_step', { step: 'welcome', goal: 'own' }, { count: 4 }),
    row('daily_usage', { schema: 2, engine_up: true, totals: { errors: { conflict: 2 }, workstreams: 7 }, setup: { repos: 33, tracker: 'linear' } })], list);
  assert.equal(r.events, 6);
  assert.deepEqual(r.findings, []);
  assert.equal(report(r), 'Outcome Factory events checked: 6. Findings: 0.\n');
});

test('a name, email, path, repository, title, message, address, location or person profile is flagged', () => {
  const at = ['person', 'example.com'].join('@');
  const r = audit([
    row('app_opened', { name: 'Someone', email: at, repo: 'org/app', title: 'Fix it', message: 'hello there', $ip: '203.0.113.9', $geoip_city_name: 'Somewhere' }),
    row('onboarding_step', { step: '~/code' }),
    row('outcome_done', { child_tickets: 2 }, { person: { id: '0191a8f0-1111-7000-8000-000000000001', properties: {} } }),
  ], list);
  assert.deepEqual(fields(r).sort(), [
    'app_opened $geoip_city_name: personal field, not on the allowlist x1',
    'app_opened $ip: a network address is stored x1',
    'app_opened email: personal field, not on the allowlist x1',
    'app_opened email: value holds a path, an email or words x1',
    'app_opened message: personal field, not on the allowlist x1',
    'app_opened message: value holds a path, an email or words x1',
    'app_opened name: personal field, not on the allowlist x1',
    'app_opened repo: personal field, not on the allowlist x1',
    'app_opened repo: value holds a path, an email or words x1',
    'app_opened title: personal field, not on the allowlist x1',
    'app_opened title: value holds a path, an email or words x1',
    'onboarding_step step: not one of its listed words x1',
    'onboarding_step step: value holds a path, an email or words x1',
    'outcome_done (person profile): a person profile is stored x1',
  ]);
  for (const v of ['Someone', at, 'org/app', 'Fix it', 'hello there', '203.0.113.9', 'Somewhere', '~/code']) {
    assert.ok(!report(r).includes(v), `the report holds no stored value (${v})`);
  }
});

test('an unknown event, an unknown field and a count stored as true or false are flagged with their count', () => {
  const r = audit([
    row('screen_viewed', {}, { count: 3 }),
    row('daily_usage', { odd: 1, totals: { alarms: false, errors: { transient: true, mystery: 1 } } }, { count: 2 }),
  ], list);
  assert.deepEqual(fields(r), [
    'daily_usage odd: not on the allowlist x2',
    'daily_usage totals.alarms: not a number zero or above x2',
    'daily_usage totals.errors.mystery: not on the allowlist x2',
    'daily_usage totals.errors.transient: not a number zero or above x2',
    'screen_viewed (event): event not on the allowlist x3',
  ]);
});

test('a fault report keeps its own-code file and function, and a path, a home folder or words there are flagged', () => {
  const ok = audit([row('app_fault', { kind: 'crash', cause: 'crash-signal', file: 'mac/main.swift', line: 42, function: 'Runtime.start' })], list);
  assert.deepEqual(ok.findings, []);
  const r = audit([row('app_fault', { kind: 'crash', cause: 'crash-signal', file: '~/app/main.swift', line: 1, function: 'do it' })], list);
  assert.deepEqual(fields(r).sort(), [
    'app_fault file: not a file of our own code x1',
    'app_fault function: not a function name x1',
    'app_fault function: value holds a path, an email or words x1',
  ]);
  assert.ok(!report(r).includes('someone'));
});

test('the PostHog person id PostHog gives events with no profile is not a profile', () => {
  assert.deepEqual(audit([row('app_opened', {}, { person: { id: '00000000-0000-0000-0000-000000000000', properties: null } })], list).findings, []);
});

test('only the two Outcome Factory libraries are read: other products in the project are left alone', () => {
  const r = audit([{ event: 'render', properties: { email: 'x' }, person: null }, { event: 'daily_summary', properties: { $lib: 'other' } }], list);
  assert.deepEqual(r.findings, []);
  assert.deepEqual(LIBS, ['outcome-factory-mac', 'outcome-factory-engine']);
  assert.match(QUERY, /WHERE e\.properties\.\$lib IN \('outcome-factory-mac', 'outcome-factory-engine'\)/);
  assert.doesNotMatch(QUERY, /\b(DELETE|ALTER|INSERT|UPDATE)\b/i, 'the live read changes nothing');
});

test('the live read pages through PostHog query results with a bearer key and parses stored JSON', async () => {
  const calls = [];
  const pages = [[['app_opened', JSON.stringify(base), '00000000-0000-0000-0000-000000000000', '']], []];
  const fetch = async (url, init) => {
    calls.push({ url, auth: init.headers.authorization, q: JSON.parse(init.body).query.query });
    return { ok: true, json: async () => ({ results: pages[calls.length - 1] }) };
  };
  const rows = await fetchRows({ key: 'phx_test', project: '1', page: 1, fetch });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].properties.$lib, 'outcome-factory-mac');
  assert.equal(calls[0].url, 'https://us.posthog.com/api/projects/1/query/');
  assert.equal(calls[0].auth, 'Bearer phx_test');
  assert.match(calls[1].q, /LIMIT 1 OFFSET 1$/);
  await assert.rejects(fetchRows({ key: 'k', project: '1', fetch: async () => ({ ok: false, status: 403 }) }), /PostHog answered 403/);
});
