// The engine's busy share: the cpu time ps prints is read in seconds, and a busy loop reads as busy.
import test from 'node:test';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { cpuSeconds, busy } from '../scripts/engine-busy.mjs';

test('the cpu time of ps is read in seconds', () => {
  assert.equal(cpuSeconds('0:05.50'), 5.5);
  assert.equal(cpuSeconds(' 12:03'), 723);
  assert.equal(cpuSeconds('1:02:03'), 3723);
  assert.equal(cpuSeconds('2-00:00:10'), 172810);
});

test('a process that spins reads as busy and one that waits reads as idle', async () => {
  const spin = spawn(process.execPath, ['-e', 'for (;;) {}']), wait = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)']);
  try {
    const [a, b] = await Promise.all([busy(spin.pid, 1), busy(wait.pid, 1)]);
    assert.ok(a.busy > 0.5, JSON.stringify(a));
    assert.ok(b.busy < 0.2, JSON.stringify(b));
  } finally { spin.kill(); wait.kill(); }
});
