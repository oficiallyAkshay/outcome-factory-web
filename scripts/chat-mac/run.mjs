// Runs the chat cases the Mac app changes (places with "mac-app") in the built Mac app, one launch for each case:
//   node scripts/chat-mac/run.mjs <out folder> <engine folder> [app folder]
// The engine is the engine's test engine on a database file (scripts/chat-mac/engine.mjs), found by the app through engine.json in a
// home of its own. Each launch runs scripts/chat-mac/probe.js in the app's page (mac/core.swift ChatProbe) and reads the text it leaves.
// It writes <out>/chat-mac-outcomes.json, [{ key, place: 'mac-app', attempts }], which scripts/chat-run.mjs --merge puts in chat-results.json.
// A case that fails and then passes is a fail (the second run is kept beside the first). Exit 1 when a case fails that is not on KNOWN_RED.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCases, KNOWN_RED } from '../../tests/chat-cases-list.mjs';
import { verdict } from '../chat-results.mjs';
import { isMain } from '../is-main.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const wait = ms => new Promise(r => setTimeout(r, ms));
const stamp = (...a) => console.log(`[${new Date().toISOString()}]`, ...a);

export const macCases = () => buildCases().filter(c => c.places.includes('mac-app')).map(c => c.key);

function startEngine(engineDir, db, port, token) {
  const child = spawn(process.execPath, [join(root, 'scripts/chat-mac/engine.mjs'), engineDir, db, String(port), token ?? ''], { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((ok, no) => {
    let s = '';
    child.stdout.on('data', d => { s += d; if (s.includes('\n')) ok({ child, ...JSON.parse(s.split('\n')[0]) }); });
    child.on('exit', c => no(new Error(`the engine ended with ${c}`)));
  });
}
const portOf = url => Number(new URL(url).port);
const asked = (e, path) => fetch(`${e.url}${path}`, { headers: { authorization: `Bearer ${e.token}` } }).then(r => r.json(), () => null);

// One launch of the app on the engine; resolves with the cases the script returned, or one failed case.
function launch(app, home, key, out, script, env = {}) {
  const bin = join(app, 'Contents/MacOS/OutcomeFactory');
  return new Promise(resolveRun => {
    const child = spawn(bin, [], { env: { ...process.env, OF_HOME: home, OF_CHAT_PROBE: script, OF_CHAT_PROBE_OUT: out, ...env }, stdio: 'ignore' });
    const stop = setTimeout(() => child.kill('SIGKILL'), 120_000);
    child.on('exit', () => {
      clearTimeout(stop);
      try { const r = JSON.parse(readFileSync(out, 'utf8')); resolveRun(r[0] ?? { attempt: 'fail', why: 'no case came back' }); }
      catch { resolveRun({ attempt: 'fail', why: 'the app ended without a result' }); }
    });
  });
}

export async function run(outDir, engineDir, app = join(root, 'mac/build/Outcome Factory.app')) {
  mkdirSync(outDir, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), 'chat-mac-')), db = join(home, 'board.db');
  let engine = await startEngine(resolve(engineDir), db, 0);
  const port = portOf(engine.url), token = engine.token;
  const claim = () => writeFileSync(join(home, 'engine.json'), JSON.stringify({ pid: engine.pid, port, token }));
  claim();
  const body = readFileSync(join(root, 'scripts/chat-mac/probe.js'), 'utf8');
  const outcomes = [];
  try {
    for (const key of macCases()) {
      const attempts = [];
      for (let n = 1; n <= 2; n++) {
        const script = join(home, `probe-${key}.js`), out = join(home, `out-${key}-${n}.json`);
        writeFileSync(script, `const CASE = ${JSON.stringify(key)};\n${body}`);
        rmSync(out, { force: true });
        const running = launch(app, home, key, out, script);
        // The restart case: once the reply is in the chat, the engine stops, stays away a moment and starts again on the same board.
        let r;
        if (key === 'flow.restart') {
          const watch = (async () => {
            for (let i = 0; i < 400 && !existsSync(out); i++) {
              const m = await asked(engine, '/api/questions/T-1/chat');
              if (m?.messages?.some(x => x.from === 'agent' && /test reply agent/.test(x.text ?? ''))) {
                await wait(500); engine.child.kill(); await wait(2500);
                engine = await startEngine(resolve(engineDir), db, port, token); claim(); stamp('the engine started again');
                return;
              }
              await wait(300);
            }
          })();
          r = await running; await watch;
        } else r = await running;
        stamp(key, `run ${n}:`, r.attempt, r.why ?? '');
        attempts.push(r.attempt);
        if (r.attempt !== 'fail') break;
      }
      outcomes.push({ key, place: 'mac-app', attempts });
    }
  } finally { engine.child.kill(); }
  writeFileSync(join(outDir, 'chat-mac-outcomes.json'), JSON.stringify(outcomes, null, 1));
  return outcomes;
}

if (isMain(import.meta.url)) {
  const outcomes = await run(process.argv[2] ?? 'chat-out', process.argv[3], process.argv[4]);
  const bad = outcomes.filter(o => verdict(o.attempts) !== 'pass' && !KNOWN_RED.some(k => k.key === o.key));
  for (const o of outcomes) console.log(`${verdict(o.attempts).padEnd(7)} ${o.key}${KNOWN_RED.some(k => k.key === o.key) ? ' (known red)' : ''}`);
  process.exitCode = bad.length ? 1 : 0;
}
