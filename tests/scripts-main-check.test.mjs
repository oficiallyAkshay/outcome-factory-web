// Every script in scripts/ decides it is the started script through scripts/is-main.mjs, never by comparing process.argv[1],
// which holds the unresolved path and so runs nothing when the checkout is reached through a symlinked folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const dir = fileURLToPath(new URL('../scripts/', import.meta.url));

test('no script compares process.argv[1] with its own address', () => {
  const bad = readdirSync(dir).filter((f) => f.endsWith('.mjs') && f !== 'is-main.mjs'
    && /process\.argv\[1\]\s*(===|&&)/.test(readFileSync(join(dir, f), 'utf8')));
  assert.deepEqual(bad, []);
});
