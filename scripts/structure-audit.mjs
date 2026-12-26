#!/usr/bin/env node
// The structure audit: one result for every page and Mac app source file, on four topics.
//   structure  - too many top-level things in one file, or lines so long the file is dense
//   dead       - a name nothing else uses (an export, a CSS class, a Swift type or function)
//   copies     - a run of lines that another file holds too
//   oversized  - more lines than the limit for its kind of file
// node scripts/structure-audit.mjs record [result.json]   the slow part: reads every file, writes the saved result
// node scripts/structure-audit.mjs table [result.json]    prints the per-file table in Markdown (docs/audit/structure.md)
// `node scripts/front-end-check.mjs audit` reads the saved result and prints one number.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';

export const TOPICS = ['structure', 'dead', 'copies', 'oversized'];
export const LIMITS = { js: 400, css: 400, html: 400, swift: 600, mjs: 400, sh: 200 }; // lines
export const MAX_DECLS = 40, MAX_LINE = 300, WINDOW = 6, MIN_LINE = 30;
const SOURCE = /^(web|mac)\/.*\.(js|css|html|swift|mjs|sh)$/;
const SKIP = /(^|\/)(vendor|build|local|\.build)\//;
const root = fileURLToPath(new URL('../', import.meta.url));
const ext = p => p.slice(p.lastIndexOf('.') + 1);
const words = text => new Set(text.match(/[A-Za-z_][\w-]*/g) ?? []);

// Which files are the audit's: every tracked page and Mac app source file, never a vendored library or a build folder.
export const isSource = p => SOURCE.test(p) && !SKIP.test(p);

// The names a file defines, by kind of file.
export function definitions(path, text) {
  const out = new Set();
  const e = ext(path);
  if (e === 'js' || e === 'mjs') {
    for (const m of text.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+)/gm)) out.add(m[1]);
    for (const m of text.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const n of m[1].split(',')) { const k = n.trim().split(/\s+as\s+/).pop(); if (k) out.add(k); }
  } else if (e === 'css') {
    for (const m of text.matchAll(/\.([A-Za-z_][\w-]*)(?=[\s,.:>{[+~)#]|$)/g)) out.add(m[1]);
  } else if (e === 'swift') {
    for (const m of text.matchAll(/^(?:(?:private|fileprivate|final|public|internal)\s+)*(?:func|class|struct|enum|protocol)\s+([\w]+)/gm)) out.add(m[1]);
  }
  return [...out];
}

const declCount = (path, text) => {
  const e = ext(path);
  if (e === 'swift') return (text.match(/^\s{0,4}(?:(?:private|fileprivate|final|public|internal|static)\s+)*(?:func|class|struct|enum|extension|protocol)\s/gm) ?? []).length;
  if (e === 'css') return (text.match(/^[^\s@}/*][^{]*\{/gm) ?? []).length;
  return (text.match(/^(?:export\s+)?(?:async\s+)?(?:function|class|const|let)\s/gm) ?? []).length;
};

const normal = line => line.trim().replace(/\s+/g, ' ');
// Windows of WINDOW consecutive lines (blank and short lines skipped), keyed by their text.
function windows(text) {
  const lines = text.split('\n').map(normal).filter(l => l.length >= MIN_LINE && !/^(\/\/|\/\*|\*|import |#)/.test(l));
  const out = new Map();
  for (let i = 0; i + WINDOW <= lines.length; i++) out.set(lines.slice(i, i + WINDOW).join('\n'), i);
  return out;
}

// files: { path: text }, extra: { path: text } (tests and scripts, read only to see what uses a name).
// Returns { files: { path: { lines, bytes, structure, dead, copies, oversized } }, findings: [{ file, topic, detail }] }.
// refusals: [{ file, topic, reason }], a finding the repository lists as settled by a written reason. A listed finding with a reason
// is counted as settled (kept on the file as `refused`, not as a finding); one with no reason (empty, or under MIN_REASON characters) still counts.
export const MIN_REASON = 20;
export const hasReason = x => typeof x?.reason === 'string' && x.reason.trim().length >= MIN_REASON;
export function audit(files, extra = {}, refusals = []) {
  const refused = new Map(refusals.filter(x => x && hasReason(x) && TOPICS.includes(x.topic)).map(x => [`${x.file}|${x.topic}`, x.reason.trim()]));
  const all = { ...extra, ...files };
  const bag = new Map(Object.entries(all).map(([p, t]) => [p, words(t)]));
  const dyn = new Set(Object.values(all).flatMap(t => [...t.matchAll(/([\w-]+-)\$\{/g)].map(m => m[1]))); // class names built at run time: p2-${state}
  const wins = new Map(Object.entries(files).map(([p, t]) => [p, windows(t)]));
  const owners = new Map();
  for (const [p, w] of wins) for (const k of w.keys()) { if (!owners.has(k)) owners.set(k, new Set()); owners.get(k).add(p); }
  const res = { files: {}, findings: [] };
  for (const [path, text] of Object.entries(files)) {
    const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0), e = ext(path);
    const r = { lines, bytes: Buffer.byteLength(text), structure: [], dead: [], copies: [], oversized: [] };
    const decls = declCount(path, text), long = text.split('\n').filter(l => l.length > MAX_LINE).length;
    if (e !== 'css' && decls > MAX_DECLS) r.structure.push(`${decls} top-level declarations`);
    if (long && e !== 'css') r.structure.push(`${long} lines over ${MAX_LINE} characters`);
    if (lines > (LIMITS[e] ?? 400)) r.oversized.push(`${lines} lines, limit ${LIMITS[e] ?? 400}`);
    for (const name of definitions(path, text)) {
      const own = (text.match(new RegExp(`(?<![\\w$-])${name.replace(/[$]/g, '\\$')}(?![\\w$-])`, 'g')) ?? []).length;
      const elsewhere = [...bag].some(([p, b]) => p !== path && b.has(name));
      // JS and Swift: the one definition is the only mention; CSS: no other file names the class.
      const used = e === 'css' ? elsewhere || [...dyn].some(d => name.startsWith(d)) : own > 1 || elsewhere; // an export only its own file uses is a needless export, not dead code
      if (!used) r.dead.push(name);
    }
    const mine = wins.get(path), dup = new Map();
    for (const k of mine.keys()) for (const o of owners.get(k)) if (o !== path) dup.set(o, (dup.get(o) ?? 0) + 1);
    for (const [o, n] of [...dup].sort((a, b) => b[1] - a[1]).slice(0, 3)) r.copies.push(`${n} repeated ${WINDOW}-line runs with ${o}`);
    r.refused = {};
    for (const t of TOPICS) if (r[t].length && refused.has(`${path}|${t}`)) { r.refused[t] = refused.get(`${path}|${t}`); r[t] = []; }
    res.files[path] = r;
    for (const t of TOPICS) if (r[t].length) res.findings.push({ file: path, topic: t, detail: r[t].slice(0, 5).join('; ') + (r[t].length > 5 ? ` (+${r[t].length - 5})` : '') });
  }
  return res;
}

// The audit's own planted bad cases: a file over its limit, an export nothing uses, a copied run of lines and a file of too many
// declarations. Each must be found, and the clean file beside them must not be.
const has0 = (r, f, t) => r.files[f]?.[t]?.length > 0;
export function plantsCaught(run = audit) {
  const body = n => Array.from({ length: n }, (_, i) => `export const planted${n}x${i} = value => value.map(item => item + ${i}) // a line long enough`).join('\n');
  const run6 = Array.from({ length: 8 }, (_, i) => `const copiedLine${i} = compute(argument${i}, another${i}, third${i}); // copied`).join('\n');
  const files = {
    'web/clean.js': 'export const used = 1\n',
    'web/user.js': 'import { used } from "./clean.js"; console.log(used)\n',
    'web/big.js': Array.from({ length: LIMITS.js + 5 }, (_, i) => `const filler${i} = ${i}`).join('\n') + '\n',
    'web/dead.js': 'export const nobodyCallsThis = 1\n',
    'web/copy-a.js': run6 + '\n', 'web/copy-b.js': run6 + '\n',
    'web/many.js': body(MAX_DECLS + 5).replace(/^export /gm, '') + '\n',
  };
  const r = run(files), has = (f, t) => r.files[f]?.[t]?.length > 0;
  // A listed refusal with a reason settles its finding; the same listing with no reason leaves it counted.
  const withWhy = run(files, {}, [{ file: 'web/big.js', topic: 'oversized', reason: 'a planted reason that is long enough' }]);
  const noWhy = run(files, {}, [{ file: 'web/big.js', topic: 'oversized', reason: '' }, { file: 'web/dead.js', topic: 'dead' }]);
  if (has0(withWhy, 'web/big.js', 'oversized') || !has0(noWhy, 'web/big.js', 'oversized') || !has0(noWhy, 'web/dead.js', 'dead')) return false;
  return has('web/big.js', 'oversized') && has('web/dead.js', 'dead') && has('web/copy-a.js', 'copies') && has('web/many.js', 'structure')
    && TOPICS.every(t => !has('web/clean.js', t)) && !has('web/user.js', 'dead');
}

// What `audit` prints: the findings counted in the saved result, or 999 (never 0) when the result cannot be read, is over an hour
// old or is from the future, does not hold a result for every file and topic it counts, or the planted cases were not caught.
export const FAIL = 999, MAX_AGE = 36e5;
export function count(resultText, { now = Date.now(), plants = plantsCaught } = {}) {
  try {
    const r = JSON.parse(resultText), files = Object.values(r.files ?? {});
    if (!Number.isFinite(r.at) || now - r.at > MAX_AGE || r.at - now > 6e4 || !files.length || !Array.isArray(r.findings)) return FAIL;
    if (files.some(f => !TOPICS.every(t => Array.isArray(f[t])))) return FAIL; // a file without a result for each topic
    const n = files.reduce((a, f) => a + TOPICS.reduce((b, t) => b + (f[t].length ? 1 : 0), 0), 0);
    if (r.findings.length !== n || !Number.isInteger(r.count) || r.count !== n) return FAIL;
    return plants() ? n : FAIL;
  } catch { return FAIL; }
}

// ---- reading the repository ----
const tracked = () => execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter(Boolean);
const read = p => readFileSync(root + p, 'utf8');
export const REFUSALS = 'docs/audit/refusals.json';
export function readRefusals() { try { const x = JSON.parse(read(REFUSALS)); return Array.isArray(x) ? x : []; } catch { return []; } }
export function auditRepo() {
  const names = tracked(), files = {}, extra = {};
  for (const p of names.filter(isSource)) files[p] = read(p);
  for (const p of names.filter(p => /\.(mjs|js|swift|html|sh|yml|md|json)$/.test(p) && !isSource(p) && !/(^|\/)vendor\//.test(p))) { try { extra[p] = read(p); } catch { /* not readable: leaves nothing using the name */ } }
  return audit(files, extra, readRefusals());
}

export const table = res => ['| file | lines | structure | dead code | copies | oversized |', '|---|---|---|---|---|---|',
  ...Object.entries(res.files).sort(([a], [b]) => a < b ? -1 : 1).map(([p, r]) => `| ${p} | ${r.lines} | ${TOPICS.slice(0, 4).map(t => r[t].length ? r[t].slice(0, 3).join('; ').replace(/\|/g, '/') : 'clean').join(' | ')} |`)].join('\n') + '\n';

if (isMain(import.meta.url)) {
  const [part, file = `${process.env.OF_HOME || `${process.env.HOME}/.outcome-factory`}/structure-audit-result.json`] = process.argv.slice(2);
  if (part === 'record') {
    const res = auditRepo();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ at: Date.now(), count: res.findings.length, files: res.files, findings: res.findings }));
    console.log(`${Object.keys(res.files).length} files, ${res.findings.length} findings`);
  } else if (part === 'table') process.stdout.write(table(JSON.parse(readFileSync(file, 'utf8'))));
  else { console.error('usage: structure-audit.mjs record|table [result.json]'); process.exit(2); }
}
