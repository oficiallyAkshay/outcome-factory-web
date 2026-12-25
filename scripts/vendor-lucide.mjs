// Writes web/vendor/lucide/icons.js from an unpacked lucide-static package, so the page uses Lucide icons with no
// network and no build step. Add a name to NAMES and run again:
//   npm pack lucide-static@<version> && tar -xzf lucide-static-<version>.tgz
//   node scripts/vendor-lucide.mjs <path to the unpacked package folder>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAMES = ['settings', 'chevron-down', 'chevron-left', 'refresh-cw', 'keyboard', 'laptop', 'x', 'compass', 'target', 'message-circle-question-mark', 'network', 'lightbulb', 'command', 'plus', 'check', 'scroll-text', 'fingerprint'];
const pkg = process.argv[2];
if (!pkg) { console.error('usage: node scripts/vendor-lucide.mjs <lucide-static package folder>'); process.exit(2); }
const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'vendor', 'lucide');
mkdirSync(out, { recursive: true });

// Keep only the drawing (the elements inside <svg>); the page wraps it in one <svg> of its own.
const inner = name => readFileSync(join(pkg, 'icons', `${name}.svg`), 'utf8').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s+/g, ' ').trim();
const body = NAMES.map(n => `  '${n}': '${inner(n).replace(/'/g, "\\'")}',`).join('\n');
writeFileSync(join(out, 'icons.js'), `// Lucide icons ${version} (ISC license, LICENSE beside this file). Made by scripts/vendor-lucide.mjs; do not edit.
const PATHS = {
${body}
};
// An icon as inline SVG that takes the text colour. Decorative: the control around it carries the name.
export const icon = (name, size = 16) => \`<svg class="ico" width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">\${PATHS[name] ?? ''}</svg>\`;
`);
writeFileSync(join(out, 'LICENSE'), readFileSync(join(pkg, 'LICENSE'), 'utf8'));
console.log(`lucide ${version}: ${NAMES.length} icons -> ${out}`);
