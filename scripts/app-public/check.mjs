// The public-app check, one part per word: `node scripts/app-public/check.mjs config [--saved <file>] [--tree <folder>]`.
// It prints one number and nothing else.
//
// config: builds the settings of one commit twice, without the owner's config repository and with it, and counts
//   (a) owner values that show without it (in the built defaults, the shipped settings file or the defaults' source), plus
//   (b) owner values that are missing with it (the built settings drop them).
// The config repository's slow build is read from a saved result, never run here:
//   { "at": "<ISO time>", "ownerSettings": { "<key>": "<value>" } }   (path: --saved, else env OF_CONFIG_SAVED)
// works [<group>]: how many items of the group have no evidence yet (no group: all). Groups: workflows (one item for each
//   file of .github/workflows), jobs (the page release, the app release, both alert jobs, the traffic count) fork (a pull
//   request from a fork starts no job that can read a secret), install (the download answers with no sign-in, the app opens
//   with no security warning, the first screen shows) and old-app (the oldest app still in use took the page update and
//   the app update, and the old repository name reaches the new one). The private evidence file (--evidence, else env OF_WORKS_EVIDENCE):
//   { "items": { "<item>": { "link": "<run, log or settings link>", "at": "<ISO time>" } } }. An item counts as seen only with a
//   link and a time after the switch to the protected release environment. It prints 999, never 0, when the file or the
//   workflow folder could not be read, or when its own planted missing item was not counted.
// config prints 999, never 0, when something could not be read, when the saved result is over 1 hour old, or when its own
// planted bad case (an owner value put into the defaults) was not counted.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FAIL = 999;
const MAX_AGE_MS = 60 * 60 * 1000;
export const SWITCH_AT = '2026-12-25T04:56:31Z';
export const INSTALL = ['install:download', 'install:open', 'install:first-screen'];
export const JOBS = ['job:page-release', 'job:app-release', 'job:page-alert', 'job:app-alert', 'job:traffic-count'];
export const OLD_APP = ['old-app:page-update', 'old-app:app-update', 'old-app:redirect'];
const here = dirname(fileURLToPath(import.meta.url));
let nonce = 0;

const text = v => typeof v === 'string' && v.trim() !== '';

// The count for one tree (a folder holding web/model/owner-settings.js and web/settings.json) and the owner's values.
export async function measure(tree, owner) {
  const modPath = join(tree, 'web/model/owner-settings.js');
  const mod = await import(pathToFileURL(modPath).href + '?n=' + nonce++);
  const sourceText = readFileSync(modPath, 'utf8');
  const shippedText = readFileSync(join(tree, 'web/settings.json'), 'utf8');
  const without = mod.ownerSettings(JSON.parse(shippedText));
  const withOwner = mod.ownerSettings(owner);
  const own = Object.entries(owner).filter(([, v]) => text(v));
  let shows = 0, missing = 0;
  for (const [k, v] of own) {
    const seen = Object.values(without).includes(v) || Object.values(mod.DEFAULTS).includes(v) || shippedText.includes(v) || sourceText.includes(v);
    if (seen) shows++;
    if (!(k in mod.DEFAULTS) || withOwner[k] === mod.DEFAULTS[k]) missing++; // an unknown key, or a value the build dropped
  }
  return shows + missing;
}

// The planted bad case: a copy of the tree whose defaults hold an owner value. It must count as at least 1.
async function planted(tree) {
  const dir = mkdtempSync(join(tmpdir(), 'app-public-'));
  try {
    cpSync(join(tree, 'web/model/owner-settings.js'), (mkdirSync(join(dir, 'web/model'), { recursive: true }), join(dir, 'web/model/owner-settings.js')));
    cpSync(join(tree, 'web/settings.json'), join(dir, 'web/settings.json'));
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    const file = join(dir, 'web/model/owner-settings.js');
    const src = readFileSync(file, 'utf8');
    const value = 'https://planted-owner-value.example/notes.html';
    const next = src.replace(/(whatsNewSite:\s*)''/, `$1'${value}'`);
    if (next === src) return false; // the planting did not apply: not a catch
    writeFileSync(file, next);
    return (await measure(dir, { whatsNewSite: value })) >= 1;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export async function config({ saved, tree = join(here, '../..'), now = Date.now() } = {}) {
  try {
    const s = JSON.parse(readFileSync(saved, 'utf8'));
    const age = now - Date.parse(s.at);
    if (!Number.isFinite(age) || age > MAX_AGE_MS || age < -60000) return FAIL;
    if (!s.ownerSettings || typeof s.ownerSettings !== 'object' || Array.isArray(s.ownerSettings)) return FAIL;
    if (!(await planted(tree))) return FAIL;
    return await measure(tree, s.ownerSettings);
  } catch { return FAIL; }
}

// The items of every group, from the workflow files of the tree.
export function items(tree = join(here, '../..')) {
  const files = readdirSync(join(tree, '.github/workflows')).filter(f => /\.ya?ml$/.test(f));
  return { workflows: files.map(f => 'workflow:' + f.replace(/\.ya?ml$/, '')), jobs: JOBS, fork: ['fork:no-secret-no-deploy'], install: INSTALL, 'old-app': OLD_APP };
}

export function works({ group, evidence, tree, now = Date.now() } = {}) {
  try {
    const all = items(tree);
    const groups = group ? [group] : Object.keys(all);
    if (groups.some(g => !all[g]) || all.workflows.length === 0) return FAIL;
    const seen = JSON.parse(readFileSync(evidence, 'utf8')).items;
    if (!seen || typeof seen !== 'object' || Array.isArray(seen)) return FAIL;
    const unseen = id => {
      const e = seen[id];
      const t = e && Date.parse(e.at);
      return !(e && text(e.link) && Number.isFinite(t) && t >= Date.parse(SWITCH_AT) && t <= now + 60000);
    };
    if (!unseen('planted:missing-item')) return FAIL; // the planted missing item must be counted
    return groups.flatMap(g => all[g]).filter(unseen).length;
  } catch { return FAIL; }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [part, ...rest] = process.argv.slice(2);
  const opt = n => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
  const n = part === 'works' ? works({ group: rest.find((a, i) => !a.startsWith('--') && !rest[i - 1]?.startsWith('--')), evidence: opt('--evidence') ?? process.env.OF_WORKS_EVIDENCE }) : part === 'config' ? await config({ saved: opt('--saved') ?? process.env.OF_CONFIG_SAVED, ...(opt('--tree') ? { tree: opt('--tree') } : {}) }) : FAIL;
  process.stdout.write(`${n}\n`);
}
