// The trial gives one answer whatever the number of its processes, and whether the ticket pages sit inside the copy or in a folder.
// Its own file (tests/window-compare.test.mjs holds the rest, and two sibling files hold the other parts), so the slow parts run side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstLine, withShort, windowShow, trial } from '../scripts/window-compare.mjs';

const FIXTURE = fileURLToPath(new URL('./fixtures/window-board.json', import.meta.url));
const copy = withShort(JSON.parse(readFileSync(FIXTURE, 'utf8')));

test('the trial finds only the menu bar and notices different on a board that is the same', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'of-window-test-'));
  try {
    const planted = join(dir, 'planted.json'), plain = join(dir, 'plain.json');
    const light = copy.tickets.map(t => (t.id === 'OF-2' ? { ...t, title: 'Habit lists' } : t));
    writeFileSync(planted, JSON.stringify({ ...copy, short: light }));
    writeFileSync(plain, JSON.stringify(copy));
    const GB = 2 ** 30;
    const same = await trial(plain, { mac: false, free: () => 0 });
    assert.equal(same.mismatches, 2, `only the menu bar and notices, left out here, differ: ${firstLine(same)}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
