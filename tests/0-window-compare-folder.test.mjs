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

test('the trial reads the ticket pages from files the same as from inside the copy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'of-window-test-'));
  try {
    const planted = join(dir, 'planted.json'), plain = join(dir, 'plain.json');
    const light = copy.tickets.map(t => (t.id === 'OF-2' ? { ...t, title: 'Habit lists' } : t));
    writeFileSync(planted, JSON.stringify({ ...copy, short: light }));
    writeFileSync(plain, JSON.stringify(copy));
    const GB = 2 ** 30;
    // The same board with the ticket pages in a folder reads the same as with them inside the copy.
    const detailsDir = join(dir, 'details');
    mkdirSync(detailsDir);
    for (const [id, d] of Object.entries(copy.details)) writeFileSync(join(detailsDir, `${encodeURIComponent(id)}.json`), JSON.stringify(d));
    const { details, ...rest } = copy, folder = join(dir, 'folder.json');
    writeFileSync(folder, JSON.stringify({ ...rest, detailsDir }));
    const [inside, beside] = [await windowShow(plain, 'full', { parts: 1 }), await windowShow(folder, 'full', { parts: 1 })];
    assert.deepEqual(beside, inside);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
