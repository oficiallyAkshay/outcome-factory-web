// Packs web/ for a front-end release: <out>/page-<build>.tar.gz and <out>/page.json {version, build, minEngineApi, sha256, signature}. With OF_PAGE_SIGNING_KEY set, page.json carries
// the signature the app requires; `--keygen` prints a new key pair.
// `version` is the Outcome Factory release number people see (OF_VERSION, for example 0.4.3); without one it is left out and
// the app shows its own. `build` is the commit time (UTC, yyyyMMddHHmmss): a later commit is a bigger number, so it orders
// downloads and names folders, and never shows. `--stamp <file>` only writes {version, build, minEngineApi} there (the build
// marks the front end inside the app with it). `--next <release>` prints the release after it (v0.4.2 gives 0.4.3).
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, cpSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';
import { clean, scan } from './release-clean.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const stampOf = seconds => new Date(seconds * 1000).toISOString().replace(/\D/g, '').slice(0, 14);

const RELEASE = /^\d+\.\d+\.\d+$/;
// The release after an engine release tag: the one that will count this merge.
export function nextPatch(tag) {
  const v = String(tag ?? '').trim().replace(/^v/, '');
  if (!RELEASE.test(v)) throw new Error(`not a release number: ${tag}`);
  const [a, b, c] = v.split('.').map(Number);
  return `${a}.${b}.${c + 1}`;
}

export function pageInfo(seconds, source = readFileSync(join(root, 'web/page.json'), 'utf8'), version = process.env.OF_VERSION) {
  const { minEngineApi } = JSON.parse(source);
  if (!RELEASE.test(minEngineApi ?? '')) throw new Error('web/page.json needs minEngineApi like 1.2.3');
  const v = String(version ?? '').trim().replace(/^v/, '');
  if (v && !RELEASE.test(v)) throw new Error(`OF_VERSION must be a release number like 1.2.3, not ${version}`);
  return { ...(v ? { version: v } : {}), build: stampOf(seconds), minEngineApi };
}

// The signature (base64) the app checks: Ed25519 over "page-<build>:<sha256>", made with the private key (PKCS8 DER, base64).
export function signPage(build, sha256, privateKey) {
  const key = createPrivateKey({ key: Buffer.from(privateKey, 'base64'), format: 'der', type: 'pkcs8' });
  return sign(null, Buffer.from(`page-${build}:${sha256}`), key).toString('base64');
}

// A new key pair: the private key goes in the page release secret, the public key in mac/page-key.txt (the app's OFPageKey).
export function newKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicKey: publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64'),
           privateKey: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64') };
}

export function pack(out, seconds, privateKey = process.env.OF_PAGE_SIGNING_KEY, src = join(root, 'web')) {
  const info = pageInfo(seconds);
  const stage = mkdtempSync(join(tmpdir(), 'page-'));
  try {
    cpSync(src, stage, { recursive: true });
    clean(stage); // no picture metadata, machine leftovers or home paths go in the archive
    const left = scan(stage);
    if (Object.values(left).some(n => n > 0)) throw new Error(`the page still holds private text: ${JSON.stringify(left)}`);
    writeFileSync(join(stage, 'page.json'), JSON.stringify(info) + '\n');
    mkdirSync(out, { recursive: true });
    const archive = join(out, `page-${info.build}.tar.gz`);
    execFileSync('tar', ['-czf', archive, '-C', stage, '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
    const sha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
    const signed = { ...info, sha256, ...(privateKey ? { signature: signPage(info.build, sha256, privateKey) } : {}) };
    writeFileSync(join(out, 'page.json'), JSON.stringify(signed) + '\n');
    return { ...signed, archive };
  } finally { rmSync(stage, { recursive: true, force: true }); }
}

if (isMain(import.meta.url)) {
  let seconds;
  try { seconds = Number(execFileSync('git', ['log', '-1', '--format=%ct'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); }
  catch { seconds = Math.floor(Date.now() / 1000); }
  const [a, b] = process.argv.slice(2);
  if (a === '--keygen') console.log(JSON.stringify(newKeyPair()));
  else if (a === '--stamp') writeFileSync(b, JSON.stringify(pageInfo(seconds)) + '\n');
  else if (a === '--next') console.log(nextPatch(b));
  else console.log(pack(a ?? 'dist', seconds).build);
}
