// The load run prints one row for each page and the share of first frames within 100 ms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';

test('the load run prints a row for each page and the share within 100 ms', { timeout: 120000 }, () => {
  const out = execFileSync(process.execPath, ['scripts/draw-load.mjs', '1', '1'], { encoding: 'utf8' });
  for (const page of ['Home', 'Graph', 'Outcome', 'Ticket', 'Questions', 'Runs', 'Learning', 'Settings']) assert.match(out, new RegExp(`^${page}\\s+\\d+\\s+\\d+\\s+\\d+ ms\\s+\\d/1$`, 'm'));
  assert.match(out, /all pages: \d+\/8 within 100 ms/);
});

test('the load run counts frames by own work and says when jobs outnumber cores', { timeout: 180000 }, () => {
  const jobs = availableParallelism() + 1;
  const out = execFileSync(process.execPath, ['scripts/draw-load.mjs', String(jobs), '1'], { encoding: 'utf8' });
  assert.match(out, new RegExp(`note: ${jobs} jobs share ${availableParallelism()} cores`));
  assert.match(out, /own work: \d+\/\d+ pages used under 100 ms of CPU/);
  assert.match(out, /all pages: \d+\/\d+ within 100 ms \(\d+\.\d%, not judged against 99%: run with at most \d+ jobs\)/);
  assert.doesNotMatch(out, /target 99%/);
  const one = execFileSync(process.execPath, ['scripts/draw-load.mjs', '1', '1'], { encoding: 'utf8' });
  assert.doesNotMatch(one, /note:/);
  assert.match(one, /target 99%\)/);
});
