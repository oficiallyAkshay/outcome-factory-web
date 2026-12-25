// Takes the raster pictures and motion out of .github/notes. A feature's note media is only needed until its merge is
// recorded: scripts/record-merge.mjs uploads it to the engine's "app" release, and the release serves it from then on.
// The drawn .svg pictures are small and stay. Run from the repository root; it only stages the removals (git rm).
// Usage (.github/workflows/record.yml, after the record): node scripts/notes-prune.mjs
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const DIR = '.github/notes/';
const MEDIA = /\.(gif|webm|mp4|mov|png|jpe?g|webp)$/i;

// The tracked files of the notes folder that are media.
export const mediaIn = files => files.filter(f => f.startsWith(DIR) && MEDIA.test(f));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
  const drop = mediaIn(git('ls-files', DIR).split('\n').filter(Boolean));
  if (drop.length) git('rm', '-q', '--', ...drop);
  console.log(`notes: ${drop.length} media file${drop.length === 1 ? '' : 's'} removed`);
}
