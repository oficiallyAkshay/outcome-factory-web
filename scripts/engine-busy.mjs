// The engine's busy share of one core over a stretch of time: node scripts/engine-busy.mjs <pid> <seconds>
// It reads the process's cpu time (ps) at the start and at the end and prints {"pid", "seconds", "busy"} where busy is 0..1 of one core.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

// ps prints cpu time as [[dd-]hh:]mm:ss(.ss); the answer is in seconds.
export function cpuSeconds(text) {
  const [days, rest] = text.trim().includes('-') ? text.trim().split('-') : ['0', text.trim()];
  const parts = rest.split(':').map(Number);
  return Number(days) * 86400 + parts.reduce((a, n) => a * 60 + n, 0);
}
// Linux counts cpu time in 10 ms ticks in /proc, where ps rounds to whole seconds; a short window needs the ticks.
export function procSeconds(stat, ticks = 100) {
  const f = stat.slice(stat.lastIndexOf(')') + 2).split(' '); // fields after "pid (comm) ": state is f[0], utime f[11], stime f[12]
  return (Number(f[11]) + Number(f[12])) / ticks;
}
const cpu = pid => {
  try { return procSeconds(readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { /* no /proc: use ps */ }
  return cpuSeconds(execFileSync('ps', ['-o', 'cputime=', '-p', String(pid)], { encoding: 'utf8' }));
};

export async function busy(pid, seconds) {
  const a = cpu(pid), t = Date.now();
  await new Promise(r => setTimeout(r, seconds * 1000));
  const used = cpu(pid) - a, wall = (Date.now() - t) / 1000;
  return { pid: Number(pid), seconds: Math.round(wall), busy: Math.round((used / wall) * 1000) / 1000 };
}

if (isMain(import.meta.url)) {
  const [pid, seconds] = process.argv.slice(2);
  if (!pid || !(Number(seconds) > 0)) { console.error('usage: node scripts/engine-busy.mjs <pid> <seconds>'); process.exit(2); }
  console.log(JSON.stringify(await busy(pid, Number(seconds))));
}
