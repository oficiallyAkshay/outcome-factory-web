// True when this module is the script node was started with, also when it was started through a symlinked folder:
// node resolves the symlink in import.meta.url but not in process.argv[1], so a plain comparison silently runs nothing.
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function isMain(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  let real = argv1;
  try { real = realpathSync(argv1); } catch { /* a path that no longer exists compares as given */ }
  return metaUrl === pathToFileURL(real).href;
}
