#!/usr/bin/env node
// Load run: JOBS processes draw every page of a made-up 6,400-ticket board at once, ROUNDS clicks each; prints the table of first frames
// and the share within 100 ms (the target is 99 of 100). Run: node scripts/draw-load.mjs [jobs=8] [rounds=7]
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';

const PAGES = { Home: '#/', Graph: '#/graph', Outcome: '#/outcomes/OF-1', Ticket: '#/ticket/OF-5', Questions: '#/needs', Runs: '#/outcomes/OF-1/activity', Settings: '#/setup' };
const LIMIT = 100;

async function job(rounds) {
  const { bootBig, bigBoard } = await import('../tests/helpers/big-board.mjs');
  const b = await bootBig(bigBoard()), out = [];
  for (const [name, hash] of Object.entries(PAGES)) for (let i = 0; i < rounds; i++) { await b.go('#/learning'); { const c0 = process.cpuUsage(), ms = await b.go(hash), c = process.cpuUsage(c0); out.push([name, ms, (c.user + c.system) / 1000]); } }
  b.stop(); process.stdout.write(JSON.stringify(out)); process.exit(0);
}

async function main() {
  const jobs = Number(process.argv[2] ?? 8), rounds = Number(process.argv[3] ?? 7), self = fileURLToPath(import.meta.url);
  const runs = Array.from({ length: jobs }, () => new Promise((res, rej) => { let s = ''; const p = spawn(process.execPath, [self, '--job', String(rounds)]); p.stdout.on('data', d => { s += d; }); p.on('close', c => (c ? rej(new Error(`job exited ${c}`)) : res(JSON.parse(s)))); }));
  const all = (await Promise.all(runs)).flat(), by = {};
  const cpu = {};
  for (const [n, ms, c] of all) { (by[n] ??= []).push(ms); (cpu[n] ??= []).push(c); }
  const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil(a.length * p) - 1)];
  console.log(`${jobs} jobs, ${all.length} first frames\npage        median   p99   own work   within ${LIMIT} ms`);
  for (const [n, a] of Object.entries(by)) console.log(`${n.padEnd(11)} ${q(a, .5).toFixed(0).padStart(5)} ${q(a, .99).toFixed(0).padStart(5)}   ${q(cpu[n], .5).toFixed(0).padStart(5)} ms   ${a.filter(x => x < LIMIT).length}/${a.length}`);
  const ok = all.filter(([, ms]) => ms < LIMIT).length;
  console.log(`all pages: ${ok}/${all.length} within ${LIMIT} ms (${(ok / all.length * 100).toFixed(1)}%, target 99%)`);
}

if (process.argv[2] === '--job') await job(Number(process.argv[3]));
else if (isMain(import.meta.url)) await main();
