#!/usr/bin/env node
// Replays the new-controls check on the newest 60 merged pull requests of the archived app repository, newest first, and
// prints one number: how many were judged right in a row before the first wrong one. Each fixture in
// tests/fixtures/new-controls/<number>.json holds the number, the kind, the controls before and after (types, actions and
// file names only) and the right verdict, set by reading the pull request and not by running the check. No network.
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { judge } from './new-controls.mjs';

export const FIXTURES = new URL('../tests/fixtures/new-controls/', import.meta.url);

export function loadFixtures(dir = FIXTURES) {
  return readdirSync(dir).filter(f => /^\d+\.json$/.test(f)).map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8'))).sort((a, b) => b.number - a.number);
}

const keyOf = n => `${n.file}\t${n.control}`;

// Is the check right on this fixture: refused as the verdict says, and the same new controls named.
export function isRight(fx) {
  const got = judge({ kind: fx.kind, before: fx.before, after: fx.after });
  const want = fx.verdict.newControls.map(keyOf).sort().join('\n');
  return got.refused === fx.verdict.refused && got.newControls.map(keyOf).sort().join('\n') === want;
}

// How many, newest first, are right before the first wrong one.
export function replay(fixtures) {
  let n = 0;
  for (const fx of fixtures) { if (!isRight(fx)) break; n++; }
  return n;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(replay(loadFixtures()));
