// Captures the engine's live answers of the Check now route for tests/fixtures/proof-check-live.json, on a scratch engine (an
// in-memory store, synthetic rows, no network but 127.0.0.1). Run with the engine's source folder (a `git archive` of its main):
//   node tests/fixtures/capture-proof-check.mjs <engine folder> <engine commit> > tests/fixtures/proof-check-live.json
// Four lines: 1 a proof code reads (echo 2.6, on the engine Mac), 2 a web page code cannot read (queued for the proof check run),
// 3 a met line, 4 a line locked by 2 open build tickets under it. The ticket is read before and after the checks.
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const [eng, commit = 'its commit'] = process.argv.slice(2);
if (!eng) { console.error('usage: node tests/fixtures/capture-proof-check.mjs <engine folder> [commit]'); process.exit(2); }
const load = f => import(pathToFileURL(join(eng, f)).href);
const { open } = await load('src/db.mjs');
const { createApi } = await load('src/api.mjs');
const { writeProofs } = await load('src/proof-write.mjs');

const DAY = 86_400_000, T0 = Date.UTC(2026, 11, 14, 14);
const clock = { now: T0 + 4 * DAY + 3_600_000 };
const db = open(':memory:', { now: () => clock.now });
const body = '## Done when\n- Checkout opens in under 2 seconds [checkout]\n- The status page answers [status]\n- The cart loads [cart]\n- Refunds take one step [refunds]';
db.upsertTicket({ id: 'G', source: 's', job: 'review', intent: 'open', title: 'Checkout is fast', body });
db.upsertTicket({ id: 'G-1', source: 's', parent: 'G', outcome: 'G', job: 'build', intent: 'closed', repo: 'r', line: 1, title: 'Cache the cart call' });
db.upsertTicket({ id: 'G-2', source: 's', parent: 'G', outcome: 'G', job: 'build', intent: 'open', repo: 'r', line: 4, title: 'One-step refund' });
db.upsertTicket({ id: 'G-3', source: 's', parent: 'G', outcome: 'G', job: 'build', intent: 'open', repo: 'r', line: 4, title: 'Refund mail' });
const week = { count: 7, unit: 'days', reason: 'covers one full week of traffic' }, trigger = { type: 'clock', at: '14:00' };
const cmd = (command, read) => ({ type: 'command', command, read });
writeProofs(db, 'G', [
  { line: 1, proof: { target: { comparison: '<', number: 2, unit: 'seconds' }, window: week, trigger, source: cmd('echo 2.6', 'the seconds it prints'), readOn: 'engine Mac' } },
  { line: 2, proof: { target: { comparison: '>=', number: 99, unit: 'percent' }, window: week, trigger, source: { type: 'web-page', url: 'https://status.example.com/api/up', read: 'uptime' }, readOn: 'anywhere' } },
  { line: 3, proof: { target: { comparison: '<', number: 1, unit: 'seconds' }, window: null, trigger, source: cmd('echo 0.4', 'the seconds it prints'), readOn: 'engine Mac' } },
  { line: 4, proof: { target: { comparison: '<=', number: 1, unit: 'count' }, window: week, trigger, source: cmd('echo 1', 'the count it prints'), readOn: 'engine Mac' } },
], { by: 'owner', machines: ['engine Mac'] });
db.judgeLines('G', 'r0', [1, 2, 3, 4].map(line => ({ line, state: line === 3 ? 'met' : 'wait', next: null, value: line === 3 ? '0.4' : '0', method: 'scratch' })));
db.addCheckIns('G', 1, [2.4, 2.3, 1.8, 2.5, 2.3].map((value, i) => ({ value, made: T0 + i * DAY })));
db.addCheckIns('G', 2, [99.2, 98.1].map((value, i) => ({ value, made: T0 + i * DAY })));

const srv = createApi(db, { token: '' }).listen(0, '127.0.0.1');
await new Promise(ok => srv.once('listening', ok));
const at = `http://127.0.0.1:${srv.address().port}/api`;
const answer = async r => ({ status: r.status, body: await r.json() });
const check = n => fetch(`${at}/tickets/G/lines/${n}/check`, { method: 'POST' }).then(answer);
const lines = async () => ({ lines: (await (await fetch(`${at}/tickets/G`)).json()).lines });
const out = { captured: `outcome-factory main at ${commit}: POST /api/tickets/:id/lines/:line/check, GET /api/tickets/:id and an unknown route on a scratch engine, synthetic rows` };
out.before = await lines();
clock.now += 60_000;
out.code = await check(1);
out.queued = await check(2);
out.met = await check(3);
out.locked = await check(4);
out.after = await lines();
out.noRoute = await answer(await fetch(`${at}/no-such-route`, { method: 'POST' }));
srv.close();
process.stdout.write(`${JSON.stringify(out, null, 1)}\n`);
