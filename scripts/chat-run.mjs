// Runs the chat case tests and writes the one result file: node scripts/chat-run.mjs <out folder> [engine folder] [--browsers]
// Each case is read by the key in square brackets of its test name. The in-process run is the place "dom"; a place no run reached
// (a browser or the Mac app) stays skipped, never passed. With --browsers the cases also run in Chrome and WebKit against the engine folder
// (scripts/chat-browser.mjs); only the Mac app place stays skipped. A case that fails, and then passes on the second run, is a fail.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { buildCases } from '../tests/chat-cases-list.mjs';
import { buildResult, verdict } from './chat-results.mjs';
import { isMain } from './is-main.mjs';
import { fileURLToPath } from 'node:url';

// One TAP line is "ok 3 - [key] words" or "not ok 3 - [key] words"; a skipped test has "# SKIP".
export function readTap(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const m = /^\s*(not ok|ok) \d+ - \[([^\]]+)\]/.exec(line);
    if (m) out.push({ key: m[2], attempt: m[1] === 'not ok' ? 'fail' : /# SKIP/i.test(line) ? 'skip' : 'pass' });
  }
  return out;
}

export function outcomesOf(runs, place = 'dom') {
  const by = new Map();
  for (const run of runs) for (const { key, attempt } of run) by.set(key, [...(by.get(key) ?? []), attempt]);
  return [...by].map(([key, attempts]) => ({ key, place, attempts }));
}

const head = dir => { const r = spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : 'unknown'; };

export async function run(out, engineDir, { browsers = false } = {}) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files = readdirSync(`${root}tests`).filter(f => /^chat-cases-.*\.test\.mjs$/.test(f)).map(f => `tests/${f}`);
  const once = () => readTap(spawnSync('node', ['--test', '--test-reporter=tap', ...files], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).stdout);
  const runs = [once()];
  if (runs[0].some(x => x.attempt === 'fail')) runs.push(once().filter(x => runs[0].some(y => y.key === x.key && y.attempt === 'fail')));
  const real = browsers && engineDir ? await (await import('./chat-browser.mjs')).runBrowsers(engineDir, { log: m => console.log(m) }) : [];
  const cases = buildCases().map(c => ({ ...c, places: ['dom', ...c.places] }));
  const result = buildResult({ cases, outcomes: [...outcomesOf(runs), ...real], commits: { app: head(root), engine: engineDir ? head(engineDir) : 'unknown' } });
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/chat-results.json`, JSON.stringify(result, null, 1));
  return result;
}

// The Mac app's outcomes (scripts/chat-mac/run.mjs: [{ key, place: 'mac-app', attempts }]) put in a result: each row of the place takes its
// verdict, and the counts are made again. A case the Mac run did not return stays skipped.
export function mergeMac(result, outcomes) {
  const rows = result.rows.map(r => {
    const o = outcomes.find(x => x.key === r.key && x.place === r.place);
    return o ? { ...r, result: verdict(o.attempts) } : r;
  });
  const count = v => rows.filter(x => x.result === v).length;
  return { ...result, pass: count('pass'), fail: count('fail'), skipped: count('skipped'), rows };
}

if (isMain(import.meta.url) && process.argv[2] === '--merge') {
  // node scripts/chat-run.mjs --merge <chat-results.json> <chat-mac-outcomes.json> <out folder>
  const [, , , file, macFile, out = 'chat-out'] = process.argv;
  const r = mergeMac(JSON.parse(readFileSync(file, 'utf8')), JSON.parse(readFileSync(macFile, 'utf8')));
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/chat-results.json`, JSON.stringify(r, null, 1));
  const left = r.rows.filter(x => x.place === 'mac-app' && x.result === 'skipped');
  console.log(`chat cases with the Mac app: ${r.pass} pass, ${r.fail} fail, ${r.skipped} skipped; ${left.length} skipped for the Mac app`);
  process.exitCode = left.length ? 1 : 0;
} else if (isMain(import.meta.url)) {
  const r = await run(process.argv[2] ?? 'chat-out', process.argv[3], { browsers: process.argv.includes('--browsers') });
  console.log(`chat cases: ${r.pass} pass, ${r.fail} fail, ${r.skipped} skipped`);
  process.exitCode = r.rows.some(x => x.place === 'dom' && x.result !== 'pass') ? 1 : 0;
}
