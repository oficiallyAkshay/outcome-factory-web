#!/usr/bin/env node
// The code places of one app build, made at build time from its debug symbols, so a release build turns an address
// into a file, a line and a function of our own code with nothing more on the Mac (mac/core.swift SymbolMap reads it).
// Usage: node symbols.mjs <binary built with -g, its .dSYM beside it> > symbols-<arch>.txt
// Run it in the folder swiftc ran in (DWARF 4 names files relative to it). Only our own Swift files are named, relative to the repository root (mac/main.swift); every other address has no file.
// Needs dwarfdump, nm and swift (Xcode command line tools).
import { execFileSync } from 'node:child_process';
import { realpathSync, existsSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const OURS = /^mac\/[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*\.swift$/;
const SYMBOL = /^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)*$/;
const run = (cmd, args, input) => execFileSync(cmd, args, { input, encoding: 'utf8', maxBuffer: 1 << 28 });

/** A file of the line table, as a path relative to the repository root when it is one of ours, else null. */
export function ours(path, root = ROOT) {
  let p = path;
  try { p = realpathSync(path); } catch {}
  const rel = relative(root, p).split(sep).join('/');
  return OURS.test(rel) ? rel : null;
}

/** The rows of `dwarfdump --debug-line`: [{ at, file (ours, or null), line, epilogue }]; a sequence's end has no file. */
export function lineRows(text, root = ROOT, cwd = process.cwd()) {
  const out = [];
  let dirs = [], files = [], pending = null;
  for (const l of text.split('\n')) {
    let m;
    if (l.startsWith('debug_line[')) { dirs = []; files = []; pending = null; continue; }
    if ((m = /^include_directories\[\s*(\d+)\] = "(.*)"$/.exec(l))) { dirs[+m[1]] = m[2]; continue; }
    if ((m = /^file_names\[\s*(\d+)\]:$/.exec(l))) { pending = { i: +m[1] }; continue; }
    if (pending && (m = /^\s+name: "(.*)"$/.exec(l))) { pending.name = m[1]; continue; }
    if (pending && (m = /^\s+dir_index: (\d+)$/.exec(l))) {
      const d = dirs[+m[1]] ?? (m[1] === '0' ? cwd : ''); // DWARF 4 leaves out directory 0: the folder it was compiled in
      files[pending.i] = ours(pending.name.startsWith('/') ? pending.name : `${d}/${pending.name}`, root);
      pending = null; continue;
    }
    if ((m = /^0x([0-9a-f]+)\s+(\d+)\s+\d+\s+(\d+)\s.*$/.exec(l))) {
      const at = BigInt('0x' + m[1]);
      out.push(/\bend_sequence\b/.test(l) ? { at, file: null, line: 0 } : { at, file: files[+m[3]] ?? null, line: +m[2], epilogue: /\bepilogue_begin\b/.test(l) });
    }
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/** A demangled Swift name as a plain function name (Type.method), or null. */
export function plainName(d) {
  let s = d.trim();
  const inAt = s.lastIndexOf(' in '); if (inAt >= 0) s = s.slice(inAt + 4); // closure #1 in X.y(…)
  const ofAt = s.lastIndexOf(' of '); if (ofAt >= 0) s = s.slice(ofAt + 4); // generic specialization <…> of X.y(…)
  s = s.replace(/^(?:(?:static|class|@objc|@nonobjc|dispatch thunk|merged|specialized|async)\s+)+/, '');
  s = s.split(/[(<\s]/)[0].replace(/^_+/, '').replace(/^main\./, '');
  return s.length <= 80 && SYMBOL.test(s) ? s : null;
}

/** The map text from the line rows and the function starts ([{ at, name }]). */
export function mapText(rows, starts) {
  const files = [], names = [], fi = new Map(), ni = new Map();
  const idx = (m, list, v) => { if (v == null) return -1; if (!m.has(v)) { m.set(v, list.length); list.push(v); } return m.get(v); };
  const r = [];
  let prev = '';
  for (const x of rows) {
    // An epilogue's line is written negative: the place of its own address, never the line before a trap after it.
    const f = x.file && x.line > 0 ? idx(fi, files, x.file) : -1, key = `${f} ${f < 0 ? 0 : x.epilogue ? -x.line : x.line}`;
    if (key === prev) continue; // the same place as the row before: one row holds both
    prev = key; r.push(`R ${x.at.toString(16)} ${key}`);
  }
  const s = starts.map(x => `S ${x.at.toString(16)} ${idx(ni, names, x.name)}`);
  return ['# OFSYMBOLS 1', ...files.map(f => `F ${f}`), ...names.map(n => `N ${n}`), ...r, ...s].join('\n') + '\n';
}

function main(bin) {
  const dsym = `${bin}.dSYM`;
  if (!existsSync(dsym)) throw new Error(`no ${dsym}: build with -g`);
  const rows = lineRows(run('dwarfdump', ['--debug-line', dsym]));
  const syms = run('nm', ['-n', '--defined-only', bin]).split('\n').map(l => /^([0-9a-f]+) [tT] (\S+)$/.exec(l)).filter(Boolean);
  const plain = run('swift', ['demangle', '--simplified'], syms.map(m => m[2]).join('\n') + '\n').split('\n');
  const starts = syms.map((m, i) => ({ at: BigInt('0x' + m[1]), name: plainName(plain[i] ?? '') }));
  process.stdout.write(mapText(rows, starts));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv[2]);
