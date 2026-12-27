// The jscpd step of .github/workflows/repo-checks.yml: the copies jscpd found, as Markdown for the run summary, the ones that
// touch a file this pull request changed first. It only reports; copies never fail a run.
//   node scripts/clones-report.mjs <jscpd report> [changed files, one on each line]
import { readFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

export function report(clones, changed = []) {
  const ours = new Set(changed);
  const line = c => `- \`${c.firstFile.name}:${c.firstFile.start}\` and \`${c.secondFile.name}:${c.secondFile.start}\`, ${c.lines} lines`;
  const isNew = c => ours.has(c.firstFile.name) || ours.has(c.secondFile.name);
  const fresh = clones.filter(isNew), old = clones.filter(c => !isNew(c));
  const part = (title, list) => list.length ? [`### ${title} (${list.length})`, ...list.slice(0, 50).map(line), ...(list.length > 50 ? [`- and ${list.length - 50} more`] : [])] : [];
  return ['## Copies of code (jscpd, a warning only)', '', ...part('In files this pull request changes', fresh), '', ...part('Elsewhere', old)].join('\n') + '\n';
}

if (isMain(import.meta.url)) {
  const [file, list] = process.argv.slice(2);
  const clones = JSON.parse(readFileSync(file, 'utf8')).duplicates ?? [];
  const changed = list ? readFileSync(list, 'utf8').split('\n').filter(Boolean) : [];
  process.stdout.write(report(clones, changed));
}
