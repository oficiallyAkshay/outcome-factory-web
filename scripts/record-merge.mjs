#!/usr/bin/env node
// Records a merged pull request on the engine repository, so the engine's release counts it (the engine's
// release reads its own repository only). Its kind goes there as a ref refs/app-kinds/<merged at>-<number>-<kind>, and a feature's
// note as an annotated tag refs/app-notes/<merged at>-<number>, whose message holds its Title, Note, Picture and Steps lines
// (an older note: Motion, or Still and Motion failed, and Audience) (merged at as 20261211T031254Z). A picture, motion or
// still committed here is uploaded to the engine's "app" release and the message links it there, so the release and the
// What's new pages can show it.
// The engine reads these in scripts/next-version.mjs (a feature raises the minor) and scripts/release-notes.mjs (notes.json).
// It reads only refs whose time is after its newest release tag: --at <ISO time> names the refs with that time instead of
// the merge's, to record a pull request again that a release missed.
// Usage (.github/workflows/record.yml): node scripts/record-merge.mjs --repo <engine owner/name> --pr <file> [--at <ISO>]
//   the file: the pull request as JSON, { number, merged_at, body }. GH_TOKEN: Contents write on the engine repository.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { kindOf } from './pr-kind.mjs';

export const RELEASE = 'app';
const LINK = /^https:\/\//;
const compactTime = iso => new Date(iso).toISOString().replace(/\.\d+/, '').replace(/[-:]/g, '');
// Each "<label>: <value>" line outside an HTML comment (the template's guide), as the engine reads it; one value or null.
const one = (body, label) => {
  const v = [...String(body ?? '').replace(/<!--[\s\S]*?-->/g, '').matchAll(new RegExp(`^[ \\t]*${label}:[ \\t]*(.*?)[ \\t]*\\r?$`, 'gim'))].map(m => m[1]).filter(Boolean);
  return v.length === 1 ? v[0] : null;
};

// What to write for one merged pull request: { kind: <ref>, note: { ref, message, upload: { path, name } | null } | null }.
// download: the address files of the engine's "app" release are served from. at: the time the refs carry (the merge's).
export function records(pr, { download, at = pr.merged_at }) {
  const time = compactTime(at), kind = kindOf(pr.body) ?? 'fix';
  const result = { kind: `refs/app-kinds/${time}-${pr.number}-${kind}`, note: null };
  const note = one(pr.body, 'Note');
  if (kind !== 'feature' || !note) return result;
  let upload = null;
  const media = label => {
    const v = one(pr.body, label);
    if (!v || LINK.test(v)) return v;
    upload = { path: v.replace(/^\.?\//, ''), name: `note-${pr.number}-${basename(v).replace(/[^\w.-]/g, '-')}` };
    return `${download}/${upload.name}`;
  };
  // A drawn picture is the note's picture; a motion or still is only for a note that has none.
  const picture = media('Picture'), motion = picture ? null : media('Motion'), still = picture || motion ? null : media('Still');
  const title = one(pr.body, 'Title'), steps = one(pr.body, 'Steps');
  const lines = [title && `Title: ${title}`, `Note: ${note}`, picture && `Picture: ${picture}`, steps && `Steps: ${steps}`,
    motion && `Motion: ${motion}`, still && `Still: ${still}`,
    !picture && !motion && one(pr.body, 'Motion failed') && `Motion failed: ${one(pr.body, 'Motion failed')}`,
    one(pr.body, 'Audience') && `Audience: ${one(pr.body, 'Audience')}`].filter(Boolean);
  result.note = { ref: `refs/app-notes/${time}-${pr.number}`, message: `${lines.join('\n')}\n`, upload };
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), opt = name => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
  const repo = opt('--repo'), file = opt('--pr');
  if (!repo || !file) { console.error('usage: record-merge.mjs --repo <owner/name> --pr <file> [--at <ISO time>]'); process.exit(2); }
  const pr = JSON.parse(readFileSync(file, 'utf8'));
  const gh = a => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const r = records(pr, { download: `https://github.com/${repo}/releases/download/${RELEASE}`, at: opt('--at') ?? pr.merged_at });
  // A ref that is already there (a run again of the same merge) is left as it is.
  const ref = (name, sha) => {
    try { gh(['api', '-X', 'POST', `repos/${repo}/git/refs`, '-f', `ref=${name}`, '-f', `sha=${sha}`]); console.log(`wrote ${name}`); }
    catch (e) { if (!/already exists/i.test(String(e.stderr))) throw e; console.log(`${name} is already there`); }
  };
  const head = gh(['api', `repos/${repo}/commits/HEAD`, '--jq', '.sha']);
  if (r.note) {
    if (r.note.upload) {
      try { gh(['release', 'view', RELEASE, '-R', repo, '--json', 'tagName']); }
      catch { gh(['release', 'create', RELEASE, '-R', repo, '--prerelease', '--title', 'Mac app', '--notes', 'The app picks this up by itself.']); }
      const copy = join(mkdtempSync(join(tmpdir(), 'note-')), r.note.upload.name); // the asset takes the file's name
      copyFileSync(r.note.upload.path, copy);
      gh(['release', 'upload', RELEASE, copy, '-R', repo, '--clobber']);
    }
    const tag = gh(['api', '-X', 'POST', `repos/${repo}/git/tags`, '-f', `tag=${r.note.ref.replace('refs/', '')}`, '-f', `message=${r.note.message}`,
      '-f', `object=${head}`, '-f', 'type=commit', '--jq', '.sha']);
    ref(r.note.ref, tag);
  }
  ref(r.kind, head);
}
