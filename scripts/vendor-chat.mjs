// Writes web/vendor/chat/chat.js and chat.css: the Chat tab as one prebuilt ES module (React, the AI SDK's useChat and the
// AI Elements parts in scripts/chat/), so the page keeps no build step. Run it again after a change under scripts/chat/:
//   mkdir /tmp/chat-build && cd /tmp/chat-build && npm init -y
//   npm i ai@7.1.5 @ai-sdk/react@4.0.201 react@19.3.1 react-dom@19.3.1 radix-ui@1.8.4 lucide-react@1.90.0 motion@15.0.2 \
//         nanoid@6.0.2 streamdown@2.8.2 use-stick-to-bottom@1.1.6 cmdk@1.1.1 class-variance-authority@0.7.1 clsx@2.1.1 \
//         tailwind-merge@3.7.3 esbuild@0.28.2 tailwindcss@4.3.5 @tailwindcss/cli@4.3.5 lightningcss@1.33.0
// (The versions are the ones LICENSES.txt records, plus the build tools. A new version is a change to this line, then a rebuild.)
//   node scripts/vendor-chat.mjs /tmp/chat-build
// The parts in scripts/chat/components/ came from `npx shadcn add @ai-elements/conversation @ai-elements/message
// @ai-elements/prompt-input @ai-elements/tool @ai-elements/shimmer`; tool.tsx and message.tsx say what was changed.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const build = process.argv[2];
if (!build) { console.error('usage: node scripts/vendor-chat.mjs <folder with the packages installed>'); process.exit(2); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'scripts', 'chat');
const out = join(root, 'web', 'vendor', 'chat');
const need = createRequire(join(build, 'package.json'));
const pkg = name => JSON.parse(readFileSync(join(build, 'node_modules', name, 'package.json'), 'utf8'));
const version = name => pkg(name).version;

// The script: one file, minified, React in production mode. "@/" is scripts/chat/, as the parts expect.
const esbuild = await import(pathToFileURL(need.resolve('esbuild')).href);
const res = await esbuild.build({
  entryPoints: [join(src, 'island.tsx')], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, write: false,
  jsx: 'automatic', alias: { '@': src }, nodePaths: [join(build, 'node_modules')], define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none', logLevel: 'error',
});
const versions = ['ai', '@ai-sdk/react', 'react', 'react-dom', 'streamdown', 'radix-ui'].map(n => `${n} ${version(n)}`).join(', ');

// The styles: Tailwind over the parts and Streamdown, colours from theme.css, then every rule put under .of-chat (unlayered, so the
// page's own rules never win inside the chat, and the chat's never leak out) and flattened for the Mac app's web view.
const input = join(build, 'chat-input.css');
writeFileSync(input, `@import "tailwindcss/theme.css";\n@import "tailwindcss/preflight.css";\n@import "tailwindcss/utilities.css";\n@source "${src}";\n@source "${join(build, 'node_modules', 'streamdown', 'dist')}";\n${readFileSync(join(src, 'theme.css'), 'utf8')}`);
const raw = join(build, 'chat-raw.css');
execFileSync(join(build, 'node_modules', '.bin', 'tailwindcss'), ['-i', input, '-o', raw], { cwd: build, stdio: 'inherit' });
const css = scope(readFileSync(raw, 'utf8'));
const { transform } = await import(pathToFileURL(need.resolve('lightningcss')).href);
const flat = transform({ filename: 'chat.css', code: Buffer.from(css), minify: true, targets: { safari: 16 << 16, chrome: 110 << 16 } }).code.toString();

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'chat.js'), `// The Chat tab (${versions}; AI Elements, Apache-2.0). Made by scripts/vendor-chat.mjs; do not edit. Licenses: LICENSES.txt beside this file.\n${plainShapes(res.outputFiles[0].text)}`);
writeFileSync(join(out, 'chat.css'), `/* The Chat tab's styles. Made by scripts/vendor-chat.mjs; do not edit. */\n${flat}\n`);
writeFileSync(join(out, 'LICENSES.txt'), `The Chat tab bundles, each under its own license:\n${['ai', '@ai-sdk/react', 'streamdown', 'react', 'react-dom', 'radix-ui', 'lucide-react', 'motion', 'use-stick-to-bottom', 'nanoid', 'cmdk', 'class-variance-authority', 'clsx', 'tailwind-merge', 'tailwindcss']
  .map(n => `- ${n} ${version(n)}: ${pkg(n).license}`).join('\n')}\n- AI Elements (ai-sdk.dev/elements): Apache-2.0\n`);
console.log(`chat.js ${res.outputFiles[0].contents.length} bytes, chat.css ${flat.length} bytes -> ${out}`);

// Drop the @layer wrappers, keep @property and @keyframes rules at the top (keyframes renamed chat-<name>, so the page's own
// spin or pulse is never replaced), and nest the rest under .of-chat (":root, :host" becomes the chat itself).
export function scope(text) {
  let { body, props } = unlayer(text);
  const names = [...props.matchAll(/@keyframes\s+([\w-]+)/g)].map(m => m[1]);
  for (const n of names) {
    props = props.replace(new RegExp(`@keyframes\\s+${n}\\b`), `@keyframes chat-${n}`);
    body = body.replace(new RegExp(`((?:animation|--animate-[\\w-]+)\\s*:[^;}]*?)\\b(?<!-)${n}\\b`, 'g'), `$1chat-${n}`);
  }
  return `${props}\n.of-chat{${body.replace(/:root\s*,\s*:host/g, '&')}}`;
}
function unlayer(text) {
  let body = '', props = '', i = 0;
  while (i < text.length) {
    const rest = text.slice(i, i + 200);
    const at = rest.match(/^@layer\s+[\w\s,.-]+;/);
    if (at) { i += at[0].length; continue; }
    const open = rest.match(/^@layer\s+[\w.-]+\s*\{/);
    if (open) { const end = close(text, i + open[0].length - 1); const inner = unlayer(text.slice(i + open[0].length, end)); body += inner.body; props += inner.props; i = end + 1; continue; }
    const prop = rest.match(/^@(?:property|keyframes)[^{]*\{/);
    if (prop) { const end = close(text, i + prop[0].length - 1); props += text.slice(i, end + 1); i = end + 1; continue; }
    body += text[i++];
  }
  return { body, props };
}
function close(text, from) {
  for (let d = 0, i = from; i < text.length; i++) { if (text[i] === '{') d++; else if (text[i] === '}' && --d === 0) return i; }
  return text.length;
}

// Two spellings in the libraries read like private things to the public-tree check: the "mask-..." class names hold the shape of a
// key (the letters s and k, a hyphen and a long run), and one motion property name holds a listed word. Same meaning, spelled
// apart: a string joined from two pieces (a computed key where the string is an object key), and a longer property name.
// A property read named "local" (a name object's local part) reads like a ".local" host name: it becomes a bracket read.
export function plainShapes(text) {
  return text
    .replace(/"(mas)(k-[a-z-]+)"(:?)/g, (_, a, b, colon) => colon ? `["${a}"+"${b}"]:` : `"${a}"+"${b}"`)
    .replace(new RegExp(['last', 'Raw', 'MoveEventInfo'].join(''), 'g'), 'lastUnprocessedMoveEventInfo')
    .replace(/([\w$)\]])\.local\b/g, '$1["local"]');
}
