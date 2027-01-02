import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, cpSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { clean, scan } from '../scripts/release-clean.mjs';
import { pack } from '../scripts/page-pack.mjs';

const WORD = 'zorbleflux'; // a made-up private word
const WORDS = [new RegExp(WORD, 'i')];

const jpegWithExif = () => {
  const exif = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x0a]), Buffer.from('Exif\0\0ab')]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), exif, Buffer.from([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9])]);
};
const chunk = (type, data) => {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8);
  return b;
};
const pngWithText = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', Buffer.alloc(13)), chunk('tEXt', Buffer.from(`Author\0${WORD}`)), chunk('IEND', Buffer.alloc(0))]);

// A fixture that plants a private word, a home path and a picture with metadata.
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'rc-'));
  mkdirSync(join(dir, 'art'));
  writeFileSync(join(dir, 'index.html'), '<html></html>\n');
  writeFileSync(join(dir, 'notes.txt'), `config at ${["", "Users", "someone"].join("/")}/work/app and ${["", "home", "other"].join("/")}/x\n`);
  writeFileSync(join(dir, 'leftover.log'), 'a log\n');
  writeFileSync(join(dir, '.DS_Store'), 'x');
  writeFileSync(join(dir, 'art/photo.jpg'), jpegWithExif());
  writeFileSync(join(dir, 'art/shot.png'), pngWithText());
  return dir;
}

test('the scan counts a planted home path, picture metadata and leftover file by rule, with no word', () => {
  const dir = fixture();
  try {
    writeFileSync(join(dir, 'word.txt'), `hello ${WORD}\n`);
    const left = scan(dir, WORDS);
    assert.equal(left.privatePaths, 2);
    assert.equal(left.imageMetadata, 2);
    assert.equal(left.junkFiles, 2);
    assert.equal(left.privateWords, 1);
    assert.doesNotMatch(JSON.stringify(left), new RegExp(WORD));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('clean strips metadata, leftovers and home paths', () => {
  const dir = fixture();
  try {
    clean(dir);
    const left = scan(dir, WORDS);
    assert.deepEqual(left, { privateWords: 0, privatePaths: 0, imageMetadata: 0, junkFiles: 0 });
    assert.equal(existsSync(join(dir, 'leftover.log')), false);
    assert.doesNotMatch(readFileSync(join(dir, 'notes.txt'), 'utf8'), /someone|other/);
    assert.ok(!readFileSync(join(dir, 'art/shot.png')).includes(WORD), 'the picture text chunk is gone');
    assert.equal(readFileSync(join(dir, 'art/photo.jpg')).includes('Exif'), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the page archive built from a fixture holds no home path, metadata or leftover', () => {
  const src = fixture();
  const out = mkdtempSync(join(tmpdir(), 'rc-out-'));
  const unpack = mkdtempSync(join(tmpdir(), 'rc-un-'));
  try {
    writeFileSync(join(src, 'page.json'), '{"minEngineApi":"0.2.0"}');
    const r = pack(out, 1_800_000_000, undefined, src);
    execFileSync('tar', ['-xzf', r.archive, '-C', unpack]);
    assert.deepEqual(scan(unpack, WORDS), { privateWords: 0, privatePaths: 0, imageMetadata: 0, junkFiles: 0 });
  } finally { for (const d of [src, out, unpack]) rmSync(d, { recursive: true, force: true }); }
});

test('the page archive build stops when a private word is left', () => {
  const src = fixture();
  const out = mkdtempSync(join(tmpdir(), 'rc-out-'));
  const list = join(out, 'words.txt');
  try {
    writeFileSync(join(src, 'page.json'), '{"minEngineApi":"0.2.0"}');
    writeFileSync(join(src, 'word.txt'), `hello ${WORD}\n`);
    writeFileSync(list, `${WORD}\n`);
    process.env.OF_PRIVATE_WORDS_FILE = list;
    assert.throws(() => pack(out, 1_800_000_000, undefined, src), err => /private text/.test(err.message) && !err.message.includes(WORD));
  } finally { delete process.env.OF_PRIVATE_WORDS_FILE; for (const d of [src, out]) rmSync(d, { recursive: true, force: true }); }
});

test('the disk image build cleans the app folder before it signs', () => {
  const sh = readFileSync(new URL('../mac/build.sh', import.meta.url), 'utf8');
  const at = sh.indexOf('release-clean.mjs');
  assert.ok(at > 0, 'build.sh runs the cleaner');
  assert.ok(at < sh.indexOf('codesign --force --deep'), 'before the bundle is signed');
});
