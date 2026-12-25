#!/usr/bin/env node
// The note check of an app feature pull request, with the engine's own rules, so an app note reaches the engine's release
// whole: a title of 2 to 6 words and one plain sentence (the engine's scripts/plain-note.mjs, through its pr-kind.mjs noteGap),
// a drawn .svg picture and walkthrough steps, and no raster still or motion beside them. Then the engine's
// scripts/note-check.mjs draws the note on the What's new page in headless Chrome and holds it to the guide's checks.
// A fix, or a feature with "No note: <why>" (only a developer feels it), needs nothing.
// The engine is checked out beside this repository (OF_ENGINE_DIR, default engine/): its rules, never this pull request's.
// Usage (the gate check): PR_BODY="<body>" HEAD_DIR=<the pull request's files> [NOTES_FEED=<the latest notes.json>]
//   [OF_ENGINE_DIR=<engine checkout>] node scripts/note-gate.mjs
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const engineDir = (env = process.env) => resolve(env.OF_ENGINE_DIR || 'engine');
const load = (dir, file) => import(pathToFileURL(resolve(dir, 'scripts', file)).href);

// What the note lacks, in one sentence, or null when it needs nothing more. taken: the titles already in the notes feed.
export async function noteGap(body, { engine = engineDir(), taken = [] } = {}) {
  const { kindOf, noteGap: engineGap, noteOf } = await load(engine, 'pr-kind.mjs');
  const gap = engineGap(body, { taken });
  if (gap) return gap;
  const n = noteOf(body);
  if (kindOf(body) === 'feature' && n.note && (n.still || n.motion))
    return 'This feature\'s note has a raster still or a motion: its picture is the drawn .svg on its "Picture:" line; take the "Still:" and "Motion:" lines out.';
  return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const engine = engineDir(), body = process.env.PR_BODY;
  const feed = process.env.NOTES_FEED && existsSync(process.env.NOTES_FEED) ? JSON.parse(readFileSync(process.env.NOTES_FEED, 'utf8')) : null;
  const gap = await noteGap(body, { engine, taken: (feed?.entries ?? []).map(e => e.title).filter(Boolean) });
  if (gap) { console.error(gap); process.exit(1); }
  const { noteFromBody, check, WIDTHS } = await load(engine, 'note-check.mjs');
  const note = await noteFromBody(body, process.env.HEAD_DIR ?? '.');
  if (!note) { console.log('no note to check: a fix, or a feature only a developer feels'); process.exit(0); }
  const faults = await check([note]);
  if (faults.length) {
    console.error(`The note fails the engine's release note checks, drawn at ${WIDTHS.join(', ')} px:\n${faults.map(f => `- ${f}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`the note passes the engine's checks at ${WIDTHS.join(', ')} px`);
}
