// The app proves its fault reports on real faults only: no switch in the Mac app or its pages sets off a planted one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.OF_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..');
const files = dir => readdirSync(join(root, dir), { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? (e.name === 'node_modules' || e.name === 'build' ? [] : files(join(dir, e.name))) : [join(dir, e.name)]);

test('no planted fault can be set off in the app or its pages', () => {
  const switches = /OF_PLANT_FAULTS|--plant-crash|globalThis\.ofPlant|plantFaults|plantedCrash|plantedSlow|plantedError/;
  const hits = [...files('mac'), ...files('web'), ...files('.github')]
    .filter(f => /\.(swift|js|mjs|sh|yml)$/.test(f) && !f.includes(join('mac', 'tests')))
    .filter(f => switches.test(readFileSync(join(root, f), 'utf8')));
  assert.deepEqual(hits, []);
  assert.equal(existsSync(join(root, 'mac', 'planted.swift')), false, 'the planted crash file is gone');
});
