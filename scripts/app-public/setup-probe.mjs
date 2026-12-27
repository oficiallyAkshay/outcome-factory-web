// The setup probe: `OF_SETUP_CHECK=<app home>/first-setup-screen.json OF_APP_PUBLIC_REPO=<owner/name> node scripts/app-public/setup-probe.mjs <evidence.json>`.
// The app writes that file when its first setup screen shows. The probe reads it and, when the screen showed after the switch to the protected release,
// records `install:first-screen` in the evidence file that `check.mjs works install` reads. It prints 1 when it recorded the item, else 0.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SWITCH_AT } from './check.mjs';

export function probe({ file, repo, evidence, now = Date.now() }) {
  try {
    if (!file || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) return 0;
    const s = JSON.parse(readFileSync(file, 'utf8'));
    const t = Date.parse(s.at);
    if (!['welcome', 'connect'].includes(s.step) || !Number.isFinite(t) || t < Date.parse(SWITCH_AT) || t > now + 60000) return 0;
    let items = {};
    try { items = JSON.parse(readFileSync(evidence, 'utf8')).items ?? {}; } catch { /* a new file */ }
    items['install:first-screen'] = { link: `https://github.com/${repo}/releases/latest`, at: s.at };
    writeFileSync(evidence, JSON.stringify({ items }, null, 2) + '\n');
    return 1;
  } catch { return 0; }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.stdout.write(`${probe({ file: process.env.OF_SETUP_CHECK, repo: process.env.OF_APP_PUBLIC_REPO, evidence: process.argv[2] })}\n`);
}
