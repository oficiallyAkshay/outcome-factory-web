// mac/onboarding/appui.css holds the app's design tokens on .appui (the website's scenes). They are the :root blocks of web/app.css,
// copied by this script, so the two never drift: `node scripts/appui-tokens.mjs` rewrites the block, `--check` exits 1 when it differs
// (tests/appui-tokens.test.mjs runs the same check).
import { readFileSync, writeFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

const APP = new URL('../web/app.css', import.meta.url), UI = new URL('../mac/onboarding/appui.css', import.meta.url);
const uncomment = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;/g, ''); // comments and @import lines hold no tokens
// Each custom property of a block, in order, split on the semicolons outside brackets.
const decls = body => {
  const out = []; let depth = 0, cur = '';
  for (const ch of body + ';') {
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (ch === ';' && depth === 0) { const m = /^\s*(--[\w-]+)\s*:\s*([\s\S]*?)\s*$/.exec(cur); if (m) out.push([m[1], m[2]]); cur = ''; } else cur += ch;
  }
  return out;
};
// The text between the braces of every rule that starts with `sel {` at the top level.
const bodies = (css, sel) => {
  const out = []; let depth = 0, start = -1;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') { if (depth++ === 0 && css.slice(0, i).trimEnd().split('}').pop().trim() === sel) start = i + 1; }
    else if (css[i] === '}' && --depth === 0 && start >= 0) { out.push(css.slice(start, i)); start = -1; }
  }
  return out;
};
export const appTokens = () => bodies(uncomment(readFileSync(APP, 'utf8')), ':root').flatMap(decls);
export const wantedBlock = () => `.appui { color-scheme: dark; ${appTokens().map(([k, v]) => `${k}:${v};`).join(' ')} }`;
// The token line of appui.css: the .appui rule that sets --bg.
const tokenLine = css => css.split('\n').findIndex(l => l.startsWith('.appui {') && l.includes('--bg:'));
export const haveBlock = () => { const lines = readFileSync(UI, 'utf8').split('\n'), i = tokenLine(lines.join('\n')); return i < 0 ? null : lines[i]; };

if (isMain(import.meta.url)) {
  const want = wantedBlock(), have = haveBlock();
  if (process.argv.includes('--check')) { if (have !== want) { console.error('appui.css tokens differ from web/app.css :root; run node scripts/appui-tokens.mjs'); process.exit(1); } }
  else { const lines = readFileSync(UI, 'utf8').split('\n'); lines[tokenLine(lines.join('\n'))] = want; writeFileSync(UI, lines.join('\n')); }
}
