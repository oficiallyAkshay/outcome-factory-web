// The one media result file. node scripts/media-run.mjs <out folder> <engine folder>          Chrome and WebKit, writes media-browser.json
//                            node scripts/media-run.mjs --merge <out folder> <engine folder> <browser.json> [mac.json]
// --merge puts the outcomes of the browsers and the Mac app in media-results.json: every case in every place with pass, fail or skipped,
// the commit of both repositories, and the faults read against the waiting list (scripts/media/judge.mjs). Exit 1 when there is a fault.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildMediaCases, WAITING } from '../tests/media-cases-list.mjs';
import { verdict } from './chat-results.mjs';
import { judge } from './media/judge.mjs';
import { isMain } from './is-main.mjs';

const head = dir => { const r = spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : 'unknown'; };

export function buildMediaResult({ outcomes, commits, waiting = WAITING, cases = buildMediaCases() }) {
  const rows = cases.map(c => {
    const o = outcomes.find(x => x.key === c.key && x.place === c.place);
    return { key: c.key, place: c.place, result: verdict(o?.attempts), ...(o?.why ? { why: o.why } : {}) };
  });
  const faults = judge(rows, waiting);
  const count = r => rows.filter(x => x.result === r).length;
  return { commits, pass: count('pass'), fail: count('fail'), skipped: count('skipped'), waiting: waiting.map(w => ({ key: w.key, ticket: w.ticket })), faults, rows };
}

if (isMain(import.meta.url) && process.argv[2] === '--merge') {
  const [, , , out, engineDir, ...files] = process.argv;
  const outcomes = files.flatMap(f => JSON.parse(readFileSync(f, 'utf8')));
  const root = fileURLToPath(new URL('..', import.meta.url));
  const r = buildMediaResult({ outcomes, commits: { app: head(root), engine: head(engineDir) } });
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/media-results.json`, JSON.stringify(r, null, 1));
  for (const f of r.faults) console.log(`FAULT ${f.kind} ${f.key}${f.place ? ` (${f.place})` : ''}: ${f.why}`);
  console.log(`media cases: ${r.pass} pass, ${r.fail} fail, ${r.skipped} skipped, ${r.waiting.length} waiting, ${r.faults.length} faults`);
  process.exitCode = r.faults.length ? 1 : 0;
} else if (isMain(import.meta.url)) {
  const { runBrowsers } = await import('./media-browser.mjs');
  const out = process.argv[2] ?? 'media-out';
  mkdirSync(out, { recursive: true });
  const outcomes = await runBrowsers(process.argv[3], { log: m => console.log(m), outDir: out });
  writeFileSync(`${out}/media-browser.json`, JSON.stringify(outcomes, null, 1));
  console.log(`browser media cases: ${outcomes.length} run`);
}
