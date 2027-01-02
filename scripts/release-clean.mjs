// Strips private text from a folder that a release packs (the page archive, the Mac app inside the disk image):
//  - picture metadata: JPEG EXIF, XMP, IPTC and comments; PNG text, EXIF and time chunks; WebP EXIF and XMP chunks;
//  - files a machine leaves behind (.DS_Store, logs, source maps, env files, editor swap files);
//  - home-folder paths in text files, which become "~" (the first name after /Users or /home goes too).
// `scan` then counts what is still there, by rule and never by word, so a release stops when one is left. The private word list is
// read only in memory, from the file OF_PRIVATE_WORDS_FILE names (one regular expression a line); it is never printed.
// Usage: node scripts/release-clean.mjs <folder>   (cleans, then scans, and exits 1 when a find is left)
import { readFileSync, writeFileSync, readdirSync, lstatSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { isMain } from './is-main.mjs';

const JUNK = /(^|\/)(\.DS_Store|\.env(\..*)?|.*\.log|.*\.map|.*\.(swp|swo)|.*~|Thumbs\.db|\.npmrc)$/;
const TEXT = /\.(js|mjs|cjs|css|html|json|txt|md|svg|webmanifest|plist|swift|sh|ya?ml)$/i;
const IMAGE = /\.(jpe?g|png|webp)$/i;
const HOME = /(?:\/Users|\/home)\/[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\[A-Za-z0-9._ -]+/g;

export function walk(dir, base = '') {
  const out = [];
  for (const name of readdirSync(dir)) {
    const rel = base ? `${base}/${name}` : name;
    const st = lstatSync(join(dir, name));
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) out.push(...walk(join(dir, name), rel)); else out.push(rel);
  }
  return out;
}

export function stripJpeg(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const parts = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length && buf[i] === 0xff) {
    const marker = buf[i + 1];
    if (marker === 0xda || marker === 0xd9) break; // the picture data follows
    const len = buf.readUInt16BE(i + 2);
    const seg = buf.subarray(i, i + 2 + len);
    const drop = marker === 0xfe || marker === 0xed || (marker === 0xe1); // comment, IPTC, EXIF and XMP
    if (!drop) parts.push(seg);
    i += 2 + len;
  }
  parts.push(buf.subarray(i));
  return Buffer.concat(parts);
}

const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
export function stripPng(buf) {
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return buf;
  const parts = [buf.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    const end = i + 12 + len;
    if (!PNG_DROP.has(type)) parts.push(buf.subarray(i, end));
    i = end;
  }
  return Buffer.concat(parts);
}

export function stripWebp(buf) {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return buf;
  const parts = [];
  let i = 12;
  while (i + 8 <= buf.length) {
    const type = buf.toString('latin1', i, i + 4);
    const len = buf.readUInt32LE(i + 4);
    const end = Math.min(buf.length, i + 8 + len + (len & 1));
    if (type !== 'EXIF' && type !== 'XMP ') {
      const chunk = Buffer.from(buf.subarray(i, end));
      if (type === 'VP8X') chunk[8] &= ~(0x08 | 0x04); // the flags that say EXIF and XMP are present
      parts.push(chunk);
    }
    i = end;
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(body.length + 4, 4); head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

export function stripImage(name, buf) {
  if (/\.jpe?g$/i.test(name)) return stripJpeg(buf);
  if (/\.png$/i.test(name)) return stripPng(buf);
  if (/\.webp$/i.test(name)) return stripWebp(buf);
  return buf;
}

// Cleans the folder in place. Returns the counts of what it changed, by rule.
export function clean(dir) {
  const counts = { junkFiles: 0, imageMetadata: 0, privatePaths: 0 };
  for (const rel of walk(dir)) {
    const file = join(dir, rel);
    if (JUNK.test(rel)) { rmSync(file, { force: true }); counts.junkFiles++; continue; }
    if (IMAGE.test(rel)) {
      const before = readFileSync(file);
      const after = stripImage(rel, before);
      if (!after.equals(before)) { writeFileSync(file, after); counts.imageMetadata++; }
    } else if (TEXT.test(rel)) {
      const before = readFileSync(file, 'utf8');
      const after = before.replace(HOME, () => { counts.privatePaths++; return '~'; });
      if (after !== before) writeFileSync(file, after);
    }
  }
  return counts;
}

function privateWords(file = process.env.OF_PRIVATE_WORDS_FILE) {
  if (!file) return [];
  return readFileSync(file, 'utf8').split('\n').map(l => l.trim()).filter(Boolean).map(l => new RegExp(l, 'i'));
}

function hasMetadata(name, buf) {
  if (/\.jpe?g$/i.test(name) || /\.png$/i.test(name) || /\.webp$/i.test(name)) return !stripImage(name, buf).equals(buf);
  return false;
}

// Counts what is left, by rule. Never returns a word.
export function scan(dir, words = privateWords()) {
  const counts = { privateWords: 0, privatePaths: 0, imageMetadata: 0, junkFiles: 0 };
  for (const rel of walk(dir)) {
    if (JUNK.test(rel)) { counts.junkFiles++; continue; }
    const buf = readFileSync(join(dir, rel));
    if (IMAGE.test(rel) && hasMetadata(rel, buf)) counts.imageMetadata++;
    if (TEXT.test(rel)) {
      const text = buf.toString('utf8');
      counts.privatePaths += (text.match(HOME) || []).length;
      for (const w of words) if (w.test(text)) counts.privateWords++;
    }
  }
  return counts;
}

if (isMain(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: release-clean.mjs <folder>'); process.exit(2); }
  const changed = clean(dir);
  const left = scan(dir);
  console.log(`release-clean: removed ${JSON.stringify(changed)}; left ${JSON.stringify(left)}`);
  if (Object.values(left).some(n => n > 0)) process.exit(1);
}
