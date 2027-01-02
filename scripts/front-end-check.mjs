#!/usr/bin/env node
// The front-end check: does the page look and act the same as it did when it was recorded?
//   node scripts/front-end-check.mjs same [result.json]      prints ONE number: the differences counted, and nothing else
//   node scripts/front-end-check.mjs same --pair [before.json after.json]   prints ONE number: the differences between one fixed pair of recordings (the screens before this
//                                                           outcome's first change and at its last merge, kept as the release front-end-pair), never the newest result of main
//   node scripts/front-end-check.mjs parts                  prints ONE number: the second copies of a button, card, row, dialog or badge in the page and the Mac app
//                                                           (reads the sources, under a second); 999 when it cannot read an app or a planted restyled copy of any part is not counted
//   node scripts/front-end-check.mjs audit [result.json]     prints ONE number: the files-and-topics of the structure audit that hold a finding
//                                                           (scripts/structure-audit.mjs record saves the result); 999 when unreadable, over an hour old, or a planted case is missed
//   node scripts/front-end-check.mjs record <dir> [--baseline model.json]    (CI) draws every screen in headless Chrome, writes
//                                                           <dir>/model.json, <dir>/result.json and <dir>/pictures/*.png
//                                                           with --shard i/n it records that part of the screens, model.json and pictures only
//   node scripts/front-end-check.mjs join <dir> <shard dir>... [--baseline model.json]    (CI) puts the parts together and compares
//   node scripts/front-end-check.mjs fetch                  (the Mac) downloads the newest result of the CI run with gh
//
// The page is the real web/index.html on its ?demo engine (made-up data), at three sizes: desktop, phone and the Mac app's window.
// At each size, for each screen: every control with its place on the screen, then a fixed list of keys and of clicks, each with the
// state it leaves (a click that leaves the page as it was is a dead button). The slow part runs in CI on a free runner at each merge to
// main and is kept there (the model and the result as one artifact, the pictures as another, never in the repository). `same` reads the
// newest result in under a second: a number of differences, 0 on unchanged code.
// `same` prints 999, never 0, when it could not read the result, when the result is over an hour old, or when its own planted bad
// case (a moved button, a dead button) was not counted.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { tmpdir, homedir } from 'node:os';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';
import { count as auditCount, FAIL as AUDIT_FAIL, auditRepo } from './structure-audit.mjs';

export const FAIL = 999, MAX_AGE = 36e5, MOVE = 4; // a control that shifts or changes size by more than MOVE px has moved (a centred panel can settle 1 to 3 px apart between two loads)
export const SIZES = { desktop: [1440, 900], phone: [390, 844], mac: [1360, 860] }; // the Mac window opens at 1360 x 860 (mac/main.swift)
export const SCREENS = { home: '#/', graph: '#/graph', needs: '#/needs', learning: '#/learning', setup: '#/setup', outcome: '#/outcomes/OF-40', ticket: '#/ticket/OF-45', activity: '#/outcomes/OF-40/activity' };
export const KEYS = ['Escape', '?', '/', '0', 'ArrowDown'];
export const CLICKS = 8; // the first controls of the screen with an action, in page order
const NOW = Date.parse('2026-01-15T12:00:00Z'); // the page's clock, so "14 min ago" reads the same in every run

// ---- the comparison (pure) ----
// A model is { sizes: { <size>: { <screen>: { controls: [{ k, x, y, w, h }], actions: { <name>: { changed } } } } } }.
// Every difference counts one: a control gone, new or moved; a key or click that did something and now does nothing (a dead button), or the reverse.
export function compare(base, now) {
  let n = 0;
  const first = [], note = (...a) => { if (first.length < 5) first.push(a.join(' ')); };
  for (const [size, screens] of Object.entries(base?.sizes ?? {})) for (const [screen, was] of Object.entries(screens)) {
    const at = now?.sizes?.[size]?.[screen], where = `${size}/${screen}`;
    if (!at) { n += 1; note(where, 'is not drawn'); continue; }
    const have = new Map(at.controls.map(c => [c.k, c]));
    for (const c of was.controls) {
      const d = have.get(c.k); have.delete(c.k);
      if (!d) { n++; note(where, c.k, 'is gone'); } else if (['x', 'y', 'w', 'h'].some(f => Math.abs(d[f] - c[f]) > MOVE)) { n++; note(where, c.k, `moved (${['x', 'y', 'w', 'h'].map(f => `${c[f]}>${d[f]}`).join(' ')})`); }
    }
    for (const k of have.keys()) { n++; note(where, k, 'is new'); }
    for (const [name, a] of Object.entries(was.actions)) {
      const b = at.actions[name];
      if (!b) { n++; note(where, name, 'is not run'); } else if (a.changed !== b.changed) { n++; note(where, name, a.changed ? 'does nothing' : 'now does something'); }
    }
  }
  return { count: n, first };
}

// The check's own planted bad cases on a copy of the model: one moved button, one dead button. Each must count exactly one.
// Returns true when both were counted and an unchanged copy counted none.
export function plantsCaught(model, count = compare) {
  const copy = () => JSON.parse(JSON.stringify(model));
  const cells = Object.values(model?.sizes ?? {}).flatMap(s => Object.values(s));
  const ci = cells.findIndex(c => c.controls?.length), ai = cells.findIndex(c => Object.values(c.actions ?? {}).some(a => a.changed));
  if (ci < 0 || ai < 0) return false;
  const all = m => Object.values(m.sizes).flatMap(s => Object.values(s));
  const moved = copy(); all(moved)[ci].controls[0].x += 40;
  const dead = copy(), cell = all(dead)[ai], name = Object.keys(cell.actions).find(k => cell.actions[k].changed);
  cell.actions[name] = { changed: false };
  return count(model, copy()).count === 0 && count(model, moved).count === 1 && count(model, dead).count === 1;
}

// What `same` prints. A result is { at, count, first, model }; the number is its count, or FAIL.
// True when `same` should bring the newest result first: the saved file is missing, unreadable or over an hour old.
export function needsFetch(file, now = Date.now()) {
  try { const r = JSON.parse(readFileSync(file, 'utf8')); return !(now - r.at <= MAX_AGE && r.at - now <= 6e4); } catch { return true; }
}

export function same(resultText, { now = Date.now(), count = compare } = {}) {
  try {
    const r = JSON.parse(resultText);
    if (!Number.isInteger(r.count) || r.count < 0 || !Number.isFinite(r.at) || !r.model?.sizes) return FAIL;
    if (now - r.at > MAX_AGE || r.at - now > 6e4) return FAIL; // over an hour old, or from the future
    if (!plantsCaught(r.model, count)) return FAIL;
    return r.count;
  } catch { return FAIL; }
}

// ---- the parts check: is each part drawn once in each app? ----
// The five parts are the button, the card, the row, the dialog and the badge. Each app (the page in web/, the Mac app's guide in
// mac/onboarding/) has ONE copy of each: its markup in a parts file and its style in one style file. A second copy is markup of a part
// written out in any other script of the app, or a rule that styles a part's own class in any other style file. `parts` prints how many second copies
// there are (0 when there are none), and 999, never 0, when it could not read an app, or when its own planted restyled copy of any
// part, in either app, was not counted. Variants (.btn.lg, .garr .tbtn) are not copies: only the part's own class on its own is.
export const PART_CLASSES = { button: ['btn', 'tbtn'], badge: ['chip', 'pill'], dialog: ['dialog'], row: ['st-row'], card: ['st-card'] };
export const PART_APPS = {
  page: { dir: 'web', home: 'web/ui/parts.js', skip: /(^|\/)(vendor|fixtures|art)\//, css: { btn: 'app.css', tbtn: 'graph.css', chip: 'app.css', pill: 'app.css', dialog: 'app.css', 'st-row': 'setup.css', 'st-card': 'setup.css' } },
  mac: { dir: 'mac/onboarding', home: 'mac/onboarding/parts.js', skip: /(^|\/)art\//, css: { btn: 'appui.css', tbtn: 'appui.css', chip: 'appui.css', pill: 'appui.css', dialog: 'appui.css', 'st-row': 'appui.css', 'st-card': 'appui.css' } },
};
const stripCss = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
// The part-classes written out as markup in one script.
export const markupCopies = text => Object.entries(PART_CLASSES).flatMap(([part, names]) => names.flatMap(n => [...text.matchAll(new RegExp(`class=["'\`]${n}[ "'\`$]`, 'g'))].map(() => part)));
// The rules of one style file that style a part's own class on its own (with states, with the app's isolation prefix).
export const cssCopies = (css, file, app) => {
  const out = [];
  for (const m of stripCss(css).matchAll(/([^{}]+)\{/g)) for (let sel of m[1].split(',')) {
    sel = sel.trim().replace(/^\.appui\.appui\s+/, '');
    const c = /^\.([\w-]+)(?::[\w-]+(?:\([^)]*\))?)*$/.exec(sel)?.[1];
    if (c && app.css[c] && app.css[c] !== file) out.push(c);
  }
  return out;
};
// Second copies in one app. files: [{ path (from the repository root), text }].
export function partCopies(files, app) {
  let n = 0; const first = [];
  for (const f of files) {
    if (f.path === app.home || app.skip.test(f.path)) continue;
    const here = f.path.endsWith('.css') ? cssCopies(f.text, f.path.split('/').pop(), app) : /\.m?js$/.test(f.path) ? markupCopies(f.text) : [];
    n += here.length; if (here.length && first.length < 5) first.push(`${f.path}: ${[...new Set(here)].join(', ')}`);
  }
  return { count: n, first };
}
// Each part drawn a second time in a restyled copy, in each app: the markup in a script and the style in another style file. Each must count.
export const plants = app => Object.entries(PART_CLASSES).flatMap(([part, names]) => [
  { path: `${app.dir}/planted-${part}.js`, text: `export const x = () => \`<div class="${names[0]}" style="color:red">x</div>\`;` },
  { path: `${app.dir}/planted-${part}.css`, text: `.${names[0]} { border-radius: 40px }`, css: names[0] },
]);
export function plantsCounted(files, app, count = partCopies) {
  const now = count(files, app).count;
  return plants(app).every(p => count([...files, p], app).count === now + 1) && count([...files, ...plants(app)], app).count === now + plants(app).length;
}
// What `parts` prints: the second copies in both apps, or FAIL.
export function parts(read, { count = partCopies, apps = PART_APPS } = {}) {
  try {
    let n = 0;
    for (const app of Object.values(apps)) {
      const files = read(app);
      if (!files.some(f => f.path === app.home) || !files.some(f => f.path.endsWith('.css')) || files.filter(f => /\.m?js$/.test(f.path)).length < 3) return FAIL;
      if (!plantsCounted(files, app, count)) return FAIL;
      n += count(files, app).count;
    }
    return n;
  } catch { return FAIL; }
}
export function readApp(app, root = fileURLToPath(new URL('../', import.meta.url))) {
  const out = [], walk = d => { for (const e of readdirSync(join(root, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) walk(p); else if (/\.(m?js|css)$/.test(e.name)) out.push({ path: p, text: readFileSync(join(root, p), 'utf8') }); } };
  walk(app.dir); return out;
}

// ---- the fixed pair: this outcome's own screens, not the merges of other outcomes ----
// The release `front-end-pair` keeps two recordings (model.json files of the record step): before.json is the page just before the shared-parts merge
// and after.json the page at it; each file names its `commit`, and a pair with the same bytes or the same or a missing commit reads 999. `gh` finds the repository from GH_REPO (a fresh copy of main has no git folder to read it from). `same --pair` counts their differences, so a later merge of another outcome never moves the number.
// One pair for each merge of this outcome that changed screens: <before commit 12>-<merge commit 12>.before.json and .after.json. `same --pair` sums their differences.
export const PAIR = { release: 'front-end-pair', files: ['before.json', 'after.json'] };
// Differences settled with a reason: scripts/front-end-settled.json lists, for the merge commit (12 characters) of a pair, the screens ("size/screen") whose
// differences are the merge's intended change, each with its reason. A settled screen is left out of the count; every other screen still counts.
export const SETTLED = (() => { try { return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'front-end-settled.json'), 'utf8')); } catch { return {}; } })();
const without = (m, cells) => { const c = JSON.parse(JSON.stringify(m)); for (const k of cells) { const [size, screen] = k.split('/'); if (c.sizes?.[size]) delete c.sizes[size][screen]; } return c; };
export function samePair(beforeText, afterText, { count = compare, settled = SETTLED } = {}) {
  try {
    // One recording twice is no pair: the same bytes, or commits that are the same or not named, read 999 (never 0).
    if (beforeText === afterText) return FAIL;
    const a = JSON.parse(beforeText), b = JSON.parse(afterText);
    if (!a?.commit || !b?.commit || a.commit === b.commit) return FAIL;
    const drawn = m => Object.values(m?.sizes ?? {}).reduce((n, s) => n + Object.keys(s).length, 0);
    if (!drawn(a) || !drawn(b) || !plantsCaught(b, count)) return FAIL;
    const cells = Object.entries(settled?.[b.commit.slice(0, 12)] ?? {}).filter(([, why]) => typeof why === 'string' && why.length > 20).map(([k]) => k);
    return count(without(a, cells), without(b, cells)).count;
  } catch { return FAIL; }
}
// The first parent of a commit, from GitHub (a fresh copy of main has no git folder).
export const firstParent = sha => execFileSync('gh', ['api', `repos/${process.env.GH_REPO}/commits/${sha}`, '--jq', '.parents[0].sha'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
// The sum over every pair [{ before, after }] (file texts). A pair whose before commit is not the first parent of its after commit, or no pair at all, reads 999.
export function sumPairs(pairs, { parentOf = firstParent, count } = {}) {
  try {
    if (!pairs.length) return FAIL;
    let total = 0;
    for (const { before, after } of pairs) {
      const a = JSON.parse(before), b = JSON.parse(after);
      if (!a?.commit || !b?.commit) return FAIL;
      const parent = parentOf(b.commit);
      if (!parent || parent !== a.commit) return FAIL;
      const n = samePair(before, after, count ? { count } : {});
      if (n === FAIL) return FAIL;
      total += n;
    }
    return total;
  } catch { return FAIL; }
}
function fetchPairs(dir) { // every pair of the release, into a folder, as [{ before, after }] file texts
  execFileSync('gh', ['release', 'download', PAIR.release, '-p', '*.json', '-D', dir, '--clobber'], { stdio: ['ignore', 'ignore', 'inherit'] });
  const names = readdirSync(dir), pairs = [];
  for (const n of names.filter(x => x.endsWith('.before.json'))) {
    const m = n.replace(/\.before\.json$/, ''), other = `${m}.after.json`;
    if (!names.includes(other)) throw new Error(`no after file for ${n}`);
    pairs.push({ before: readFileSync(join(dir, n), 'utf8'), after: readFileSync(join(dir, other), 'utf8') });
  }
  return pairs;
}

export const resultPath = (env = process.env) => join(env.OF_HOME || join(homedir(), '.outcome-factory'), 'front-end-result.json');

// ---- the slow part: drive the page in headless Chrome ----
const web = fileURLToPath(new URL('../web/', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };

export function findChrome(env = process.env) {
  const cache = join(homedir(), '.cache/puppeteer'), found = [];
  try { for (const v of readdirSync(join(cache, 'chrome-headless-shell'))) found.push(join(cache, 'chrome-headless-shell', v, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')); } catch { /* no cache */ }
  try { for (const v of readdirSync(join(cache, 'chrome'))) found.push(join(cache, 'chrome', v, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'), join(cache, 'chrome', v, 'chrome-linux64/chrome')); } catch { /* no cache */ }
  // Never the owner's own Chrome app: macOS takes a headless start of it for that app.
  return [env.CHROME, env.CHROME_BIN, ...found, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p));
}

const CONTROLS = `(() => {
  const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden'; };
  const label = e => (e.getAttribute('aria-label') || e.title || e.value || e.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40);
  const seen = {}, out = [];
  for (const e of document.querySelectorAll('button, a[href], [role=button], [role=tab], input, select, textarea, summary, [data-act]')) {
    if (!vis(e)) continue;
    const r = e.getBoundingClientRect(), base = [e.tagName.toLowerCase(), e.dataset.act || e.id || '', label(e)].join('|');
    const i = seen[base] = (seen[base] ?? -1) + 1;
    out.push({ k: base + '#' + i, x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height), cx: r.left + r.width / 2, cy: r.top + r.height / 2, act: !!e.dataset.act, ext: /^https?:/.test(e.getAttribute('href') || ''), inView: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth });
  }
  return out;
})()`;
// The words on the screen as a sorted list, and which controls are picked, pressed or open (a pick changes no word; each control is named in its entry, so a pick that moves from one option to another still reads as a change): cells that arrive in another order are not a different state (their places are compared as controls).
export const STATE = `(() => { let h = 5381; const t = (document.getElementById('main') || document.body).innerText.split('\\n').map(l => l.trim()).filter(Boolean).sort().join('\\n') + '|' + location.hash + '|' + document.documentElement.scrollHeight + '|' + (document.getElementById('main') || document.body).scrollHeight + '|' + document.querySelectorAll('button, a[href], input, select, textarea, [data-act]').length + '|' + [...document.querySelectorAll('[data-act], input, select, textarea')].map(e => [e.dataset.act || e.id || e.name, e.className, e.getAttribute('aria-checked'), e.getAttribute('aria-pressed'), e.getAttribute('aria-selected'), e.getAttribute('aria-expanded'), e.checked].join(',')).sort().join(';');
  for (let i = 0; i < t.length; i++) h = (h * 33 + t.charCodeAt(i)) | 0; return String(h >>> 0); })()`;
// No animation or transition: a panel that slides in would else be measured at whatever width it had when the chart in it was drawn.
const STILL = `{ const put = () => { if (document.getElementById('front-end-check-still')) return; const root = document.head || document.documentElement; if (!root) return; const s = document.createElement('style'); s.id = 'front-end-check-still'; s.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }'; root.append(s); }; put(); for (const ev of ['readystatechange', 'DOMContentLoaded']) document.addEventListener(ev, put); }`;
// The page's font swaps in when it arrives (font-display: swap) and every line is then measured again: on a slow runner that shift fell between two recordings, so a recording waits for the fonts and the pictures first.
export const ASSETS = `(async () => { await document.fonts.ready; await Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 3000); }))); })()`;
// Each new document of a recording starts with empty storage, so a pick one action kept does not make the next action's click do nothing.
const CLEAR = 'try { localStorage.clear(); sessionStorage.clear(); } catch {}';
const FREEZE = `{ const T = ${NOW}, D = Date; globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [T])); } static now() { return T; } }; }`;

export async function openChrome(chrome) {
  const prof = mkdtempSync(join(tmpdir(), 'front-end-check-'));
  const proc = spawn(chrome, ['--headless=new', '--no-startup-window', '--disable-gpu', '--no-sandbox', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((ok, no) => { let b = ''; proc.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', () => no(new Error(`Chrome ended: ${b.slice(0, 300)}`))); });
  const sock = new WebSocket(wsUrl);
  await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
  let n = 0; const wait = new Map();
  sock.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id); };
  const send = (method, params = {}, sessionId) => new Promise(r => { const id = ++n; wait.set(id, r); sock.send(JSON.stringify({ id, method, params, sessionId })); });
  let sessionId, browserContextId;
  const s = (m, p) => send(m, p, sessionId);
  // A new tab in a browser context of its own, the old one thrown away: no storage, cookie, cache or mouse position carries over.
  const fresh = async () => {
    if (browserContextId) await send('Target.disposeBrowserContext', { browserContextId });
    ({ result: { browserContextId } } = await send('Target.createBrowserContext'));
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    ({ result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true }));
    await s('Page.enable'); // the script below runs on each new document only once the page domain is on
    await s('Page.addScriptToEvaluateOnNewDocument', { source: FREEZE + STILL });
  };
  await fresh();
  const evalIn = async expression => (await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  const close = () => { proc.kill(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* left to the temp folder */ } };
  return { s, evalIn, fresh, close };
}

export const nap = ms => new Promise(r => setTimeout(r, ms));
// The state once it has stopped changing: the same read three times, 250 ms apart (animations and timers finish), at most 5 s.
async function settled(evalIn) {
  let was = await evalIn(STATE), same = 0;
  for (let i = 0; i < 20; i++) { await nap(250); const now = await evalIn(STATE); same = now === was ? same + 1 : 0; was = now; if (same >= 2) break; }
  return was;
}
// A read repeated until it comes back the same `need` times in a row, `gap` ms apart, at most `max` reads; the last read is the answer. The page
// loads its data in several reads and draws between them, so when it runs slowly its cards can sit still for a moment and then shift:
// the words settling is not enough to measure the places of controls.
export async function stable(read, { need = 3, gap = 400, max = 25, wait = nap } = {}) {
  let was = JSON.stringify(await read()), same = 0, last;
  for (let i = 0; i < max && same < need; i++) { await wait(gap); last = await read(); const now = JSON.stringify(last); same = now === was ? same + 1 : 0; was = now; }
  return last ?? JSON.parse(was);
}
// A screen's places are the ones two loads in a row agree on: the first load of a cold browser can still shift after it has sat still for a while, and a second recording meets it warm. At most `tries` loads; the last read is the answer.
export async function agreed(read, { tries = 4 } = {}) {
  let was = await read();
  for (let i = 1; i < tries; i++) { const now = await read(); if (JSON.stringify(now) === JSON.stringify(was)) return now; was = now; }
  return was;
}
const pressKey = (s, key) => ['keyDown', 'keyUp'].reduce((p, type) => p.then(() => s('Input.dispatchKeyEvent', { type, key, text: key.length === 1 ? key : undefined })), Promise.resolve());
const clickAt = async (s, x, y) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await s('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };

// A control the recording clicks: one the page acts on, in view, not a link out. A form is no button: its centre falls on a field or on a gap
// by a pixel of layout, so a click there does something in one recording and nothing in the next.
export const clickable = c => c.act && !c.ext && c.inView && !c.k.startsWith('form|');

// CI records the screens on several runners at once: shard i of n takes every n-th cell (a size and a screen), staggered by size so
// no runner gets one screen at all three sizes. Every cell is in exactly one shard.
export const inShard = (size, screen, [i, n] = [1, 1], sizes = SIZES, screens = SCREENS) =>
  (Object.keys(screens).indexOf(screen) + Object.keys(sizes).indexOf(size) * 3) % n === i - 1;
// The shards' models put back into one, in the order a single recording makes. A cell no shard holds is an error, never a shorter model.
export function joinShards(models, sizes = SIZES, screens = SCREENS) {
  const out = { sizes: {} };
  for (const size of Object.keys(sizes)) {
    out.sizes[size] = {};
    for (const screen of Object.keys(screens)) {
      const cell = models.map(m => m.sizes?.[size]?.[screen]).find(Boolean);
      if (!cell) throw new Error(`no shard recorded ${size}/${screen}`);
      out.sizes[size][screen] = cell;
    }
  }
  return out;
}

// Records the model of the page. opts: { sizes, screens, keys, clicks, picturesDir, shard, root }
export async function record({ sizes = SIZES, screens = SCREENS, keys = KEYS, clicks = CLICKS, picturesDir, shard, root = web, chrome = findChrome() } = {}) {
  if (!chrome) throw new Error('no Chrome here');
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(root, u === '/' ? 'index.html' : u));
      if (!p.startsWith(root) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const b = await openChrome(chrome), model = { sizes: {} };
  const url = hash => `http://127.0.0.1:${srv.address().port}/index.html?demo${hash}`;
  const load = async hash => { // a fresh page each time, so no action leaves anything behind for the next
    await b.s('Page.navigate', { url: 'about:blank' });
    await b.s('Page.navigate', { url: url(hash) });
    for (let i = 0; i < 60; i++) { await nap(100); if (await b.evalIn(`!!document.getElementById('main')?.children.length`)) break; }
    await b.evalIn(ASSETS);
    await settled(b.evalIn);
  };
  try {
    for (const [size, [width, height]] of Object.entries(sizes)) {
      model.sizes[size] = {};
      for (const [screen, hash] of Object.entries(screens)) {
        if (!inShard(size, screen, shard, sizes, screens)) continue;
        // Each screen starts in a browser with nothing in it, so it reads the same whatever this run recorded before it, and the
        // shards join into one recording's model.
        await b.fresh();
        await b.s('Page.addScriptToEvaluateOnNewDocument', { source: CLEAR });
        await b.s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: size === 'phone' });
        const found = await agreed(async () => { await load(hash); await settled(b.evalIn); return stable(() => b.evalIn(CONTROLS)); });
        if (picturesDir) { mkdirSync(picturesDir, { recursive: true }); writeFileSync(join(picturesDir, `${size}-${screen}.png`), Buffer.from((await b.s('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); }
        const actions = {};
        // Whether the action changes the page: tried up to three times, so a click that missed while the page was still arriving is not dead.
        // The state it is compared with is read right before the action (after the places have sat still), so a late redraw of the page, such as the font arriving, is not taken for the action's doing.
        const tries = async act => { for (let i = 0; i < 3; i++) { await load(hash); const was = await act(); if (was !== false && (await settled(b.evalIn)) !== was) return true; } return false; };
        for (const key of keys) actions[`key ${key}`] = { changed: await tries(async () => { const was = await settled(b.evalIn); await pressKey(b.s, key); return was; }) };
        for (const c of found.filter(clickable).slice(0, clicks)) actions[`click ${c.k}`] = { changed: await tries(async () => {
          const now = (await stable(() => b.evalIn(CONTROLS), { need: 2, gap: 250, max: 12 })).find(d => d.k === c.k); // the places must sit still, or the click lands beside the control
          if (!now) return false;
          const was = await settled(b.evalIn);
          await clickAt(b.s, now.cx, now.cy);
          return was;
        }) };
        model.sizes[size][screen] = { controls: found.map(({ k, x, y, w, h }) => ({ k, x, y, w, h })), actions };
      }
    }
  } finally { b.close(); srv.close(); }
  return model;
}

function fetchResult(to) { // newest green run of the workflow, its result artifact, into the place `same` reads
  const tmp = mkdtempSync(join(tmpdir(), 'front-end-result-'));
  try {
    const id = execFileSync('gh', ['run', 'list', '--workflow', 'front-end.yml', '--branch', 'main', '--status', 'success', '--limit', '1', '--json', 'databaseId', '-q', '.[0].databaseId'], { encoding: 'utf8' }).trim();
    if (!id) throw new Error('no finished run yet');
    execFileSync('gh', ['run', 'download', id, '-n', 'front-end-result', '-D', tmp], { stdio: ['ignore', 'ignore', 'inherit'] });
    mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, readFileSync(join(tmp, 'result.json')));
    console.error(`saved run ${id} to ${to}`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

async function main(argv) {
  const [part, ...rest] = argv;
  if (part === 'same' && rest[0] === '--pair') { // the fixed pair: two named files, else the release's
    const stop = setTimeout(() => { process.stdout.write(`${FAIL}\n`); process.exit(0); }, 55e3);
    let out = FAIL, tmp;
    try {
      const files = rest.slice(1, 3);
      if (files.length >= 2) out = samePair(readFileSync(files[0], 'utf8'), readFileSync(files[1], 'utf8'));
      else { tmp = mkdtempSync(join(tmpdir(), 'front-end-pair-')); out = sumPairs(fetchPairs(tmp)); }
    } catch { /* unreadable: FAIL */ }
    if (tmp) rmSync(tmp, { recursive: true, force: true });
    clearTimeout(stop); process.stdout.write(`${out}\n`); return;
  }
  if (part === 'same') { // one number and nothing else, in under a minute, whatever goes wrong
    const stop = setTimeout(() => { process.stdout.write(`${FAIL}\n`); process.exit(0); }, 55e3);
    let out = FAIL;
    try {
      const file = rest[0] || resultPath();
      if (!rest[0] && needsFetch(file)) { try { fetchResult(file); } catch { /* no fetch: the read below gives FAIL */ } }
      out = same(readFileSync(file, 'utf8'));
    } catch { /* unreadable: FAIL */ }
    clearTimeout(stop); process.stdout.write(`${out}\n`); return;
  }
  if (part === 'parts') { // one number and nothing else, in under a minute, whatever goes wrong
    const stop = setTimeout(() => { process.stdout.write(`${FAIL}\n`); process.exit(0); }, 55e3);
    let out = FAIL;
    try { out = parts(readApp); } catch { /* unreadable: FAIL */ }
    clearTimeout(stop); process.stdout.write(`${out}\n`); return;
  }
  if (part === 'audit') { // one number and nothing else, in under a minute, whatever goes wrong
    const stop = setTimeout(() => { process.stdout.write(`${AUDIT_FAIL}\n`); process.exit(0); }, 55e3);
    let out = AUDIT_FAIL;
    try {
      if (rest[0]) out = auditCount(readFileSync(rest[0], 'utf8'));
      else { // no file named: audit the repository now (about a second), so no saved result has to exist or be fresh
        const res = auditRepo(), file = join(dirname(resultPath()), 'structure-audit-result.json');
        const text = JSON.stringify({ at: Date.now(), count: res.findings.length, files: res.files, findings: res.findings });
        try { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); } catch { /* the number does not need the saved copy */ }
        out = auditCount(text);
      }
    } catch { /* unreadable: FAIL */ }
    clearTimeout(stop); process.stdout.write(`${out}\n`); return;
  }
  if (part === 'record' || part === 'join') {
    const bi = rest.indexOf('--baseline'), si = rest.indexOf('--shard'), dir = rest[0];
    if (!dir) { console.error('usage: front-end-check.mjs record <dir> [--shard i/n | --baseline model.json] | join <dir> <shard dir>... [--baseline model.json]'); process.exit(2); }
    let model, shard;
    if (si > 0) {
      shard = String(rest[si + 1]).split('/').map(Number);
      if (!(shard.length === 2 && shard.every(Number.isInteger) && shard[0] >= 1 && shard[0] <= shard[1])) throw new Error(`--shard wants i/n, got ${rest[si + 1]}`);
    }
    if (part === 'record') model = await record({ picturesDir: join(dir, 'pictures'), shard });
    else model = joinShards(rest.slice(1, bi > 0 ? bi : undefined).map(d => JSON.parse(readFileSync(join(d, 'model.json'), 'utf8'))));
    model.commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); // the commit this recording drew, so a pair of two recordings of one commit is refused
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'model.json'), JSON.stringify(model));
    if (shard) return; // a part of the page: only the joined model is compared
    const base = bi > 0 ? JSON.parse(readFileSync(rest[bi + 1], 'utf8')) : null, { count, first } = base ? compare(base, model) : { count: 0, first: [] };
    writeFileSync(join(dir, 'result.json'), JSON.stringify({ at: Date.now(), count, first, baseline: !base, model }));
    console.log(`${new Date().toISOString()} recorded ${Object.values(model.sizes).reduce((a, s) => a + Object.keys(s).length, 0)} screens, ${count} differences${first.length ? `: ${first.join('; ')}` : ''}`);
    return;
  }
  if (part === 'fetch') { fetchResult(resultPath()); return; }
  console.error('usage: front-end-check.mjs same [result.json] | parts | audit [result.json] | record <dir> [--shard i/n | --baseline model.json] | join <dir> <shard dir>... | fetch'); process.exit(2);
}

if (isMain(import.meta.url)) await main(process.argv.slice(2)).catch(e => {
  if (['same', 'audit', 'parts'].includes(process.argv[2])) { process.stdout.write(`${FAIL}\n`); return; }
  console.error(String(e.message ?? e)); process.exit(1);
});
