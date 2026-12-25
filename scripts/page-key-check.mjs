// Fails when no key of the newest released app accepts a page release, so a page signed by a key no installed app holds is
// never published (the app would refuse it and fall back to the page inside it).
// Usage (page.yml): node scripts/page-key-check.mjs <page.json> <page-keys.txt>
// The keys file is the one the app release publishes (mac/build.sh): one base64 public key for each line.
import { readFileSync } from 'node:fs';
import { createPublicKey, verify } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const SPKI = Buffer.from('302a300506032b6570032100', 'hex');

export const keysOf = text => String(text ?? '').split(/[\s,]+/).filter(Boolean);

// The same rule as the app (PageDist.refusal): the signature must cover "page-<build>:<sha256>" under one of the keys.
export function accepts(meta, keys) {
  if (!meta?.signature || !meta.sha256 || !meta.build) return false;
  const message = Buffer.from(`page-${meta.build}:${meta.sha256}`);
  const sig = Buffer.from(meta.signature, 'base64');
  return keys.some(k => {
    try {
      const raw = Buffer.from(k, 'base64');
      if (raw.length !== 32) return false;
      return verify(null, message, createPublicKey({ key: Buffer.concat([SPKI, raw]), format: 'der', type: 'spki' }), sig);
    } catch { return false; }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [pageFile, keysFile] = process.argv.slice(2);
  if (!pageFile || !keysFile) { console.error('usage: page-key-check.mjs <page.json> <page-keys.txt>'); process.exit(2); }
  const keys = keysOf(readFileSync(keysFile, 'utf8'));
  if (!keys.length) { console.error('the newest released app lists no page key, so no install would accept this page'); process.exit(1); }
  if (!accepts(JSON.parse(readFileSync(pageFile, 'utf8')), keys)) {
    console.error('no key of the newest released app accepts this page: release an app that holds the key that signs pages first (docs/reference.md, "Changing the page key")');
    process.exit(1);
  }
  console.log('the newest released app accepts this page');
}
