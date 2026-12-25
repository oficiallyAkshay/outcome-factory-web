// The load run prints one row for each page and the share of first frames within 100 ms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('the load run prints a row for each page and the share within 100 ms', { timeout: 120000 }, () => {
  const out = execFileSync(process.execPath, ['scripts/draw-load.mjs', '1', '1'], { encoding: 'utf8' });
  for (const page of ['Home', 'Graph', 'Outcome', 'Ticket', 'Questions', 'Runs', 'Settings']) assert.match(out, new RegExp(`^${page}\\s+\\d+\\s+\\d+\\s+\\d+ ms\\s+\\d/1$`, 'm'));
  assert.match(out, /all pages: \d+\/7 within 100 ms/);
});
