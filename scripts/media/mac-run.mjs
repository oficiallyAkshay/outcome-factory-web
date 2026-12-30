// Runs every media case in the built Mac app, one launch for each case (two for second-open: the second launch is the restart):
//   node scripts/media/mac-run.mjs <out folder> <engine folder> [app folder]
// The engine is a board of its own in this process behind the run's server (scripts/media/proxy.mjs); the app finds that server through
// engine.json in a home of its own, and runs scripts/media/checks.js in its page (mac/core.swift ChatProbe, OF_CHAT_PROBE). The app
// window keeps its own size, so options-in-reach reads one size here. It writes <out>/media-mac-outcomes.json.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMediaCases } from '../../tests/media-cases-list.mjs';
import { startBoard } from './board.mjs';
import { startProxy } from './proxy.mjs';
import { isMain } from '../is-main.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const BODY = readFileSync(join(root, 'scripts/media/checks.js'), 'utf8');
const stamp = (...a) => console.log(`[${new Date().toISOString()}]`, ...a);
export const macCases = () => buildMediaCases().filter(c => c.place === 'mac-app');

// The script the app runs: the case body in an inner function, its answer in the one-row list the app writes to its out file.
export const probeScript = (c, phase) => `const CASE = ${JSON.stringify(c.case)}, SHAPE = ${JSON.stringify(c.shape)}, PHASE = ${JSON.stringify(phase)}, SIZE = 'the app window';
const __r = await (async () => {\n${BODY}\n})();
return JSON.stringify([{ key: ${JSON.stringify(c.key)}, attempt: __r.attempt, why: __r.why }]);`;

function launch(app, home, script, out) {
  const bin = join(app, 'Contents/MacOS/OutcomeFactory');
  return new Promise(done => {
    const child = spawn(bin, [], { env: { ...process.env, OF_HOME: home, OF_CHAT_PROBE: script, OF_CHAT_PROBE_OUT: out }, stdio: 'ignore' });
    const stop = setTimeout(() => child.kill('SIGKILL'), 150_000);
    child.on('exit', () => {
      clearTimeout(stop);
      try { done(JSON.parse(readFileSync(out, 'utf8'))[0] ?? { attempt: 'fail', why: 'no case came back' }); } catch { done({ attempt: 'fail', why: 'the app ended without a result' }); }
    });
  });
}

export async function run(outDir, engineDir, app = join(root, 'mac/build/Outcome Factory.app'), { only = process.env.MEDIA_ONLY } = {}) {
  mkdirSync(outDir, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), 'media-mac-'));
  const board = await startBoard(resolve(engineDir));
  const proxy = await startProxy({ enginePort: () => board.port, token: board.token, hooks: board.hooks });
  writeFileSync(join(home, 'engine.json'), JSON.stringify({ pid: process.pid, port: proxy.port, token: board.token }));
  const outcomes = [];
  try {
    for (const c of macCases().filter(x => !only || [x.case, x.key].includes(only))) {
      const attempts = [];
      let why = '';
      for (let n = 1; n <= 2; n++) {
        Object.assign(proxy.state, { answers: [], delay: 0, gate: false, clicked: false, away: false, missing: new Set(), log: [] });
        let r = { attempt: 'pass', why: '' };
        for (const phase of c.case === 'second-open' ? ['1', '2'] : ['1']) {
          const script = join(home, `probe-${c.key}.js`), out = join(home, `out-${c.key}-${n}-${phase}.json`);
          writeFileSync(script, probeScript(c, phase)); rmSync(out, { force: true });
          r = await launch(app, home, script, out);
          if (r.attempt !== 'pass') break;
        }
        stamp(c.key, `run ${n}:`, r.attempt, r.why ?? '');
        attempts.push(r.attempt); why = r.why;
        if (r.attempt !== 'fail') break;
      }
      outcomes.push({ key: c.key, case: c.case, shape: c.shape, place: 'mac-app', attempts, why });
    }
  } finally { proxy.close(); board.close(); }
  writeFileSync(join(outDir, 'media-mac-outcomes.json'), JSON.stringify(outcomes, null, 1));
  return outcomes;
}

if (isMain(import.meta.url)) await run(process.argv[2] ?? 'media-out', process.argv[3], process.argv[4]);
