// The leak gate: refuse a commit whose files hold a word from the private list.
// The list lives outside the repository (OF_LEAK_WORDS, comma-separated, or ~/.outcome-factory/leak-words.txt),
// so the scan itself names nothing private. It also refuses e-mail addresses, key-shaped strings and PEM private-key headers,
// a picture or video outside the kept folders, a home folder path, and a workflow job on a runner that is not ubuntu-latest
// or macos-latest. The gate runs gitleaks beside it (.github/workflows/gate.yml).
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';

const listFile = join(homedir(), '.outcome-factory/leak-words.txt');
const words = [
  ...(process.env.OF_LEAK_WORDS ?? '').split(','),
  ...(existsSync(listFile) ? readFileSync(listFile, 'utf8').split('\n') : []),
].map(w => w.trim().toLowerCase()).filter(Boolean);
const patterns = [
  /[\w.+-]+@(?!\d+\.\d+\.\d)[\w-]+\.[\w.]+/, // not a package pin such as name@1.2.3
  /\b(sk|ghp|gho|lin_api|xox[bp])[_-][A-Za-z0-9]{16,}/,
  /\bsk-(ant|proj)-[A-Za-z0-9_-]{16,}/, // Anthropic and OpenAI project keys: hyphens inside, which the line above stops at
  /\bgithub_pat_[A-Za-z0-9_]{16,}/, // a fine-grained GitHub token
  /\bghs_[A-Za-z0-9]{16,}/, // a GitHub app installation token
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, // any PEM private key header
  /\bAKIA[0-9A-Z]{16}\b/, // an AWS access key id
];
const allow = [/noreply@/];
const KEPT = ['web/', 'mac/', '.github/notes/']; // the only folders that hold pictures and videos
const MEDIA = /\.(png|jpe?g|gif|webp|bmp|tiff?|heic|avif|mp4|mov|webm|m4v|avi|mkv)$/i;
const MADE_UP = new Set(['sample', 'someone', 'you', 'me', 'pat', 'x', 'a', 'name', 'user', 'runner']); // names in docs and fixtures
const HOME = /(?:\/(?:Users|home)\/|[A-Za-z]:\\Users\\)([A-Za-z0-9._-]+)/g;
const RUNNERS = ['ubuntu-latest', 'macos-latest'];
const isWorkflow = f => /^\.github\/(workflows|actions)\/.+\.ya?ml$/.test(f);

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const hits = [];
for (const f of files) {
  if (MEDIA.test(f) && !KEPT.some(k => f.startsWith(k))) hits.push(`${f}:1: picture or video outside the kept folders`);
  let text;
  try { text = readFileSync(f, 'utf8'); } catch { continue; }
  // A binary file (an image) holds random bytes that look like an address; the private words are still checked in it.
  const binary = text.includes('\0');
  text.split('\n').forEach((line, i) => {
    const low = line.toLowerCase();
    for (const w of words) if (low.includes(w)) hits.push(`${f}:${i + 1}: private word`);
    if (!binary) for (const m of line.matchAll(HOME)) if (!MADE_UP.has(m[1].toLowerCase())) hits.push(`${f}:${i + 1}: home folder path`);
    if (!binary && isWorkflow(f)) {
      const r = /^\s*(?:-\s*)?runs-on\s*:\s*(.*?)\s*(?:#.*)?$/.exec(line);
      if (r && !RUNNERS.includes(r[1].replace(/^['"]|['"]$/g, ''))) hits.push(`${f}:${i + 1}: runner not ubuntu-latest or macos-latest`);
    }
    if (!binary) for (const p of patterns) if (p.test(line) && !allow.some(a => a.test(line))) hits.push(`${f}:${i + 1}: ${p.source.slice(0, 20)}`);
  });
}
if (hits.length) { console.error(hits.join('\n')); process.exit(1); }
console.log(`leak scan: ${files.length} files clean (${words.length} private words checked)`);
