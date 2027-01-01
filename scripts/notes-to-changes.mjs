#!/usr/bin/env node
// Turns each app note that is still recorded as a git ref on the engine repository (refs/app-notes/<time>-<number>, an
// annotated tag whose message holds Title, Note and Picture lines; see scripts/record-merge.mjs) and not yet released into a
// Shipsheet change file, so no note recorded before the switch is lost. A note is unreleased when its ref time is after
// the commit time of the engine's newest release tag (the rule the engine's old release used).
// The change file carries `pull`, so the next release announces it once, even when its merge is older than the cursor.
// Usage: node scripts/notes-to-changes.mjs --repo <engine owner/name> [--dir .shipsheet/changes]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isMain } from './is-main.mjs';

const REF = /^refs\/app-notes\/(\d{8}T\d{6}Z)-(\d+)$/;
const line = (message, label) => new RegExp(`^[ \\t]*${label}:[ \\t]*(.*?)[ \\t]*$`, 'im').exec(message)?.[1] || null;
export const compact = iso => new Date(iso).toISOString().replace(/\.\d+/, '').replace(/[-:]/g, '');

// The notes whose ref time is after `since` (an ISO time), as { number, message }, oldest first. notes: [{ ref, message }].
export function unreleased(notes, since) {
  const after = compact(since);
  return notes.map(n => ({ ...n, m: REF.exec(n.ref) })).filter(n => n.m && n.m[1] > after)
    .sort((a, b) => (a.m[1] + a.m[2]).localeCompare(b.m[1] + b.m[2])).map(n => ({ number: Number(n.m[2]), message: n.message }));
}

// One change file from a note. The picture link of a ref (.../note-<number>-<name>.svg) becomes the drawn file kept under
// .github/notes/<name>.svg when `has` says it is there; otherwise the link stays.
export function changeFile({ number, message }, { has = () => false } = {}) {
  const title = line(message, 'Title'), sentence = line(message, 'Note'), picture = line(message, 'Picture');
  if (!sentence) throw new Error(`the note of pull request ${number} has no Note line`);
  const local = picture && `.github/notes/${basename(picture).replace(new RegExp(`^note-${number}-`), '')}`;
  const pic = picture && (has(local) ? local : picture);
  const fields = [['kind', 'feature'], ['title', title], ['sentence', sentence], ['picture', pic], ['pull', String(number)]];
  return { name: `app-note-${number}.md`, text: `---\n${fields.filter(f => f[1]).map(f => `${f[0]}: ${f[1]}`).join('\n')}\n---\nMoved from the git ref of the old note record.\n` };
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2), opt = (n, d = null) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
  const repo = opt('--repo'), dir = opt('--dir', '.shipsheet/changes');
  if (!repo) { console.error('usage: notes-to-changes.mjs --repo <owner/name> [--dir <folder>]'); process.exit(2); }
  const gh = a => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const tag = gh(['api', `repos/${repo}/releases/latest`, '--jq', '.tag_name']);
  const since = gh(['api', `repos/${repo}/commits/${tag}`, '--jq', '.commit.committer.date']);
  const refs = gh(['api', `repos/${repo}/git/matching-refs/app-notes`, '--paginate', '--jq', '.[] | "\\(.ref) \\(.object.sha)"']).split('\n').filter(Boolean);
  const notes = refs.filter(r => REF.test(r.split(' ')[0])).map(r => {
    const [ref, sha] = r.split(' ');
    return { ref, message: gh(['api', `repos/${repo}/git/tags/${sha}`, '--jq', '.message']) };
  });
  const fresh = unreleased(notes, since);
  mkdirSync(dir, { recursive: true });
  for (const n of fresh) { const c = changeFile(n, { has: existsSync }); writeFileSync(join(dir, c.name), c.text); console.log(`wrote ${c.name}`); }
  console.log(`${fresh.length} unreleased note${fresh.length === 1 ? '' : 's'} since ${tag} (${since})`);
}
