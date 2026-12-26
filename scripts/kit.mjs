#!/usr/bin/env node
// The kit of parts, taken from the page as it is today. Designs nothing.
//   node scripts/kit.mjs held                 prints the classes and colours of the CSS that no part holds (must print nothing)
//   node scripts/kit.mjs build <dir>          draws the running page (?demo) in headless Chrome, writes <dir>/index.html, <dir>/pics/*.png and <dir>/result.json
// The page shows each part with the real CSS of web/, its states as they are drawn by the running page (hover, focus and pressed forced
// on a real element), the files that use it, and the screens where it was found. `result.json` says how many parts were drawn,
// how many specimens match their picture, and what is held by no part.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, existsSync, cpSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';
import { PARTS, PAIRS } from './kit-parts.mjs';
import { findChrome, SIZES, openChrome, nap } from './front-end-check.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), web = join(root, 'web/');
const strip = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
const cssFiles = () => readdirSync(web).filter(f => f.endsWith('.css')).sort();

// Every class name of every selector, and the selector text that holds it (for the states a part has).
export function classes(files = cssFiles()) {
  const out = new Map();
  for (const f of files) {
    const css = strip(readFileSync(join(web, f), 'utf8'));
    // flatten: selectors are the text before each `{` that is followed by declarations or a nested block
    for (const m of css.matchAll(/([^{}]+)\{/g)) {
      const sel = m[1].trim();
      if (sel.startsWith('@') || /^\d|^from|^to$/.test(sel)) continue;
      for (const c of sel.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
        const e = out.get(c[1]) ?? { files: new Set(), selectors: [] };
        e.files.add(f); e.selectors.push(sel); out.set(c[1], e);
      }
    }
  }
  return out;
}
// First part whose pattern matches owns the class.
export const ownerOf = (name, parts = PARTS) => parts.find(p => p.owns.test(name))?.id ?? null;
export const unheldClasses = (cls = classes(), parts = PARTS) => [...cls.keys()].filter(c => !ownerOf(c, parts)).sort();

// The colour, size and space values the CSS uses as literals outside :root: each must be a token (a test already forbids colour literals).
export function tokens() {
  const css = strip(readFileSync(join(web, 'app.css'), 'utf8')), out = [];
  const root = [...css.matchAll(/:root\s*\{([\s\S]*?)\n\}/g)].map(m => m[1]).join(';');
  let depth = 0, cur = '';
  for (const ch of root + ';') { if (ch === '(') depth++; else if (ch === ')') depth--; if (ch === ';' && !depth) { const m = /^\s*(--[\w-]+)\s*:\s*([\s\S]*?)\s*$/.exec(cur); if (m) out.push({ name: m[1], value: m[2] }); cur = ''; } else cur += ch; }
  return out;
}
const group = n => /^--(bg|win|side|surf2?|line[23]?|black|white|text|dim|muted|faint|edge|hover|scrim|sep|float-bg|float-bg-solid|ink-[\w-]+|lift-\d+|edge-hi)$/.test(n) ? 'Neutral colours' : /^--(acc|ask|done|ok|bad|sign|info)/.test(n) || /pale/.test(n) ? 'Meaning colours' : /^--t\d$/.test(n) ? 'Type size' : /^--w-/.test(n) ? 'Type weight' : /^--(ui|mono)$/.test(n) ? 'Type family' : /^--s\d$/.test(n) ? 'Space' : /^--(r|r-[\w]+)$/.test(n) ? 'Radius' : /^--(h-|cell|bar|vbar)/.test(n) ? 'Control size' : /^--z-/.test(n) ? 'Layer' : /^--(shadow|elev|ease|dur)/.test(n) ? 'Shadow and motion' : /(-mark|--chk|--qmark|--bubble|--bang|--gh-mark)/.test(n) ? 'Icon' : 'Other';

// ---- the states of a part, read from the CSS selectors that hold its classes ----
export function statesOf(part, cls = classes()) {
  const sels = [...cls].filter(([c]) => ownerOf(c) === part.id).flatMap(([, e]) => e.selectors);
  const has = r => sels.some(s => r.test(s));
  return { hover: has(/:hover/), focus: has(/:focus(-visible|-within)?\b/), pressed: has(/:active/), off: has(/:disabled|\[disabled\]|\.off\b|\.dis\b/), loading: has(/\.(busy|skel|loading|wait)\b/), empty: has(/\.(empty|zero|gempty|nil)\b|-empty\b/), error: has(/\.(bad|err|failed)\b|-err\b|msg-err/) };
}

// ---- who uses a part: the source files that name one of its classes ----
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'vendor' ? [] : walk(join(d, e.name))) : e.name.endsWith('.js') ? [join(d, e.name)] : []);
export function usage(cls = classes()) {
  const srcs = walk(web).map(f => ({ f: f.slice(root.length), t: readFileSync(f, 'utf8') }));
  const out = {};
  for (const p of PARTS) {
    const names = [...cls.keys()].filter(c => ownerOf(c) === p.id), hit = new Set();
    for (const s of srcs) for (const n of names) if (n.length > 2 && new RegExp(`(?<![\\w-])${n}(?![\\w-])`).test(s.t)) { hit.add(s.f); break; }
    out[p.id] = [...hit].sort();
  }
  return out;
}

// ---- the running page ----
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
// the part's own picture selector first, then every class it owns: the first one the page shows is the part's picture
const sel = p => [p.pic, ...[...classes().keys()].filter(c => ownerOf(c) === p.id).map(c => '.' + c)].join(', ');
const picSel = p => p.pic;
export const SCENES = [
  ['home', '#/'], ['graph', '#/graph'], ['needs', '#/needs'], ['question', '#/needs/OF-46'], ['learning', '#/learning'], ['setup', '#/setup'], ['new goal', '#/new'],
  ['keys dialog', '#/', ['key', '?']], ['machine menu', '#/', ['click', '.mm-btn']], ['bar cells menu', '#/', ['click', '#cells']], ['whats new', '#/', ['click', '[data-act="wn:open"]']], ['new goal typing', '#/new', ['click', '.nw-choice']],
  ['paused bar', '#/', ['eval', `(() => { const l = document.getElementById('live'); l.hidden = false; l.className = 'pill bad'; l.innerHTML = '<i></i>Paused'; })()`]],
  ['welcome tour', '#/', null, '&tour=0'],
  ['update window', '#/', ['eval', `window.ofUpdate({ phase: 'downloading', version: '9.9.9', from: '9.9.8', progress: 0.4 })`]],
  ['urgent lane', '#/', ['eval', `import('/views/urgent.js').then(m => { const u = { count: 1, running: 1, ready: false, pushedBack: 2, resumeMs: 0, slots: { total: 4, used: 1 }, fixes: [{ id: 'OF-45', title: 'A sample fix', stream: 'app', stage: 'running', jumped: [] }] }; const w = document.querySelector('.wshome') ?? document.getElementById('main'); w.insertAdjacentHTML('afterbegin', m.laneHtml(u) + m.meterHtml(u, false)); })`]],
  ['resize edge', '#/', ['eval', `document.querySelector('.tb').classList.add('rz-hot')`]],
  ['outcome', '#/outcomes/OF-40'], ['plan', '#/outcomes/OF-40/plan'], ['tickets', '#/outcomes/OF-40/tickets'], ['activity', '#/outcomes/OF-40/activity'], ['chat', '#/outcomes/OF-40/chat'], ['ticket', '#/ticket/OF-45'],
];
const SIG = ['color', 'backgroundColor', 'borderTopColor', 'borderTopWidth', 'borderTopStyle', 'borderTopLeftRadius', 'fontSize', 'fontWeight', 'fontFamily', 'letterSpacing', 'lineHeight', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'height', 'opacity', 'boxShadow', 'display'];
const SIGJS = `(el) => { const s = getComputedStyle(el), o = {}; for (const k of ${JSON.stringify(SIG)}) o[k] = s[k]; return o; }`;

const STILL = `(() => { const t = document.createElement('style'); t.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}'; document.head.appendChild(t); })()`;
export async function build(dir) {
  const chrome = findChrome(); if (!chrome) throw new Error('no Chrome here');
  mkdirSync(join(dir, 'pics'), { recursive: true }); mkdirSync(join(dir, 'web'), { recursive: true });
  cpSync(web, join(dir, 'web'), { recursive: true, filter: s => !s.endsWith('.md') });
  const srv = await new Promise(ok => { const s = createServer((req, res) => { const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u)); if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': mime[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p)); }).listen(0, '127.0.0.1', () => ok(s)); });
  const b = await openChrome(chrome), cls = classes(), found = {};
  try {
    const [W, H] = SIZES.desktop;
    await b.s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await b.s('DOM.enable'); await b.s('CSS.enable');
    const shoot = async (box, file) => { const { result } = await b.s('Page.captureScreenshot', { format: 'png', clip: { x: box.x, y: box.y, width: Math.max(1, box.w), height: Math.max(1, box.h), scale: 1 } }); writeFileSync(join(dir, 'pics', file), Buffer.from(result.data, 'base64')); };
    for (const [scene, hash, step, query = ''] of SCENES) {
      await b.s('Page.navigate', { url: 'about:blank' });
      await b.s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo${query}${hash}` });
      for (let i = 0; i < 60; i++) { await nap(100); if (await b.evalIn(`!!document.getElementById('main')?.children.length`)) break; }
      await nap(900); await b.evalIn(STILL); await nap(100);
      if (step?.[0] === 'key') { for (const type of ['keyDown', 'keyUp']) await b.s('Input.dispatchKeyEvent', { type, key: step[1], text: type === 'keyDown' ? step[1] : undefined }); await nap(500); }
      if (step?.[0] === 'eval') { await b.evalIn(step[1]); await nap(700); }
      if (step?.[0] === 'click') { await b.evalIn(`document.querySelector(${JSON.stringify(step[1])})?.click()`); await nap(600); }
      for (const p of PARTS) {
        if (found[p.id]) { (found[p.id].scenes ??= []).includes(scene) || (await b.evalIn(`!!document.querySelector(${JSON.stringify(sel(p))})`)) && found[p.id].scenes.push(scene); continue; }
        const info = await b.evalIn(`(() => { const sig = ${SIGJS}; for (const el of [...document.querySelectorAll(${JSON.stringify(picSel(p))}), ...document.querySelectorAll(${JSON.stringify(sel(p))})]) { const r = el.getBoundingClientRect(); if (r.width >= 4 && r.height >= 4 && r.width <= 1440 && r.height <= 900 && getComputedStyle(el).visibility !== 'hidden') { el.scrollIntoView({ block: 'center', inline: 'center' }); const q = el.getBoundingClientRect(); el.setAttribute('data-kit', '1'); const ph = x => { let o = ''; for (let q = x.previousElementSibling; q; q = q.previousElementSibling) o = '<' + q.tagName.toLowerCase() + (q.className?.baseVal === undefined && q.className ? ' class="' + q.className + '"' : '') + ' style="display:none"></' + q.tagName.toLowerCase() + '>' + o; return o; }; const open = [], close = []; let top = el; for (let a = el.parentElement; a && a !== document.body && open.length < 12; a = a.parentElement) { if (a.id === 'main' || /(^|\\s)(app|full)(\\s|$)/.test(a.className)) break; const at = (a.id ? ' id="' + a.id + '"' : '') + (a.className ? ' class="' + a.className + '"' : ''); open.unshift(ph(a) + '<' + a.tagName.toLowerCase() + at + '>'); top = a; close.push('</' + a.tagName.toLowerCase() + '>'); }
 const pc = top.parentElement ? getComputedStyle(top.parentElement) : null; return { ctx: pc ? { color: pc.color, fontSize: pc.fontSize, fontWeight: pc.fontWeight, lineHeight: pc.lineHeight === 'normal' ? 'normal' : String(+(parseFloat(pc.lineHeight) / parseFloat(pc.fontSize)).toFixed(4)), fontFamily: pc.fontFamily, letterSpacing: pc.letterSpacing, textTransform: pc.textTransform } : null, html: open.join('') + ph(el) + el.outerHTML.slice(0, 6000) + close.join(''), cls: el.className?.baseVal ?? el.className, tag: el.tagName.toLowerCase(), box: { x: q.left, y: q.top, w: q.width, h: q.height }, sig: sig(el) }; } } return null; })()`);
        if (!info) continue;
        found[p.id] = { ...info, scenes: [scene], states: {} };
        await shoot(info.box, `${p.id}-rest.png`);
        // the states, forced on this real element
        const { result: doc } = await b.s('DOM.getDocument', { depth: 0 });
        const { result: q } = await b.s('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '[data-kit="1"]' });
        for (const [state, forced] of [['hover', ['hover']], ['focus', ['focus', 'focus-visible']], ['pressed', ['active']]]) {
          await b.s('CSS.forcePseudoState', { nodeId: q.nodeId, forcedPseudoClasses: forced }); await nap(60);
          const now = await b.evalIn(`(() => { const el = document.querySelector('[data-kit="1"]'), r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, sig: (${SIGJS})(el), ring: getComputedStyle(el).outlineStyle }; })()`);
          const changed = SIG.some(k => now.sig[k] !== info.sig[k]) || (state === 'focus' && now.ring !== 'none');
          if (changed) { await shoot({ x: now.x - 4, y: now.y - 4, w: now.w + 8, h: now.h + 8 }, `${p.id}-${state}.png`); found[p.id].states[state] = true; }
          await b.s('CSS.forcePseudoState', { nodeId: q.nodeId, forcedPseudoClasses: [] });
        }
        await b.evalIn(`document.querySelector('[data-kit="1"]').removeAttribute('data-kit')`);
      }
    }
    // the specimens, drawn again in the kit page on the same CSS: does each match the element it came from?
    writeFileSync(join(dir, 'index.html'), pageHtml(found, cls));
    await b.s('Page.navigate', { url: 'about:blank' });
    const kitSrv = await new Promise(ok => { const s = createServer((req, res) => { const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(dir, u === '/' ? 'index.html' : u)); if (!p.startsWith(dir) || !existsSync(p)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': mime[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p)); }).listen(0, '127.0.0.1', () => ok(s)); });
    await b.s('Page.navigate', { url: `http://127.0.0.1:${kitSrv.address().port}/index.html` }); await nap(1500); await b.evalIn(STILL); await nap(100);
    const sigs = await b.evalIn(`(() => { const sig = ${SIGJS}, o = {}; for (const e of document.querySelectorAll('[data-spec]')) { const el = e.querySelector('[data-kit]'); if (el) o[e.dataset.spec] = sig(el); } return o; })()`);
    let match = 0; const miss = [];
    for (const [id, f] of Object.entries(found)) { const s = sigs?.[id]; const bad = s ? SIG.filter(k => k !== 'height' && s[k] !== f.sig[k]) : ['not drawn']; if (!bad.length) match++; else miss.push(`${id}: ${bad.map(k => s ? `${k} ${f.sig[k]} -> ${s[k]}` : k).join('; ')}`); }
    kitSrv.close();
    const r = { at: Date.now(), parts: PARTS.length, drawn: Object.keys(found).length, matched: match, mismatched: miss, notFound: PARTS.filter(p => !found[p.id]).map(p => p.id), unheld: unheldClasses(cls) };
    writeFileSync(join(dir, 'result.json'), JSON.stringify(r, null, 1));
    return r;
  } finally { b.close(); srv.close(); }
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function pageHtml(found, cls = classes()) {
  const use = usage(cls), toks = tokens(), byGroup = {};
  for (const t of toks) (byGroup[group(t.name)] ??= []).push(t);
  const css = cssFiles().map(f => `<link rel="stylesheet" href="web/${f}">`).join('\n');
  const swatch = t => /^(#|rgb|color-mix|var\()/.test(t.value) && !/^--(shadow|elev|float)/.test(t.name) ? `<i class="k-sw" style="background:var(${t.name})"></i>` : t.name.startsWith('--t') && /^--t\d$/.test(t.name) ? `<span style="font-size:var(${t.name})">Aa 123</span>` : /^--s\d$/.test(t.name) ? `<i class="k-bar" style="width:var(${t.name})"></i>` : /^--r/.test(t.name) && !/^--r-?cell/.test(t.name) ? `<i class="k-rad" style="border-radius:var(${t.name})"></i>` : '';
  const tokenHtml = Object.entries(byGroup).map(([g, l]) => `<h3>${g}</h3><div class="k-toks">${l.map(t => `<div class="k-tok">${swatch(t)}<code>${esc(t.name)}</code><small>${esc(t.value.length > 70 ? t.value.slice(0, 67) + '…' : t.value)}</small></div>`).join('')}</div>`).join('');
  const partHtml = PARTS.map(p => {
    const f = found[p.id], names = [...cls.keys()].filter(c => ownerOf(c) === p.id), st = statesOf(p, cls), pair = PAIRS.filter(x => x.part === p.id);
    const pics = f ? ['rest', 'hover', 'focus', 'pressed'].filter(s => s === 'rest' || f.states[s]).map(s => `<figure><img src="pics/${p.id}-${s}.png" alt="${esc(p.name)} ${s}"><figcaption>${s}</figcaption></figure>`).join('') : '<p class="k-none">Not on any screen the demo reaches: no picture yet.</p>';
    const stateRow = Object.entries(st).map(([k, v]) => `<span class="${v ? 'k-y' : 'k-n'}">${k}: ${v ? (f?.states[k] || k === 'off' || k === 'loading' || k === 'empty' || k === 'error' ? 'in the CSS' : 'in the CSS') : 'none today'}</span>`).join('');
    return `<section class="k-part" id="kit-${p.id}"><h3>${esc(p.name)} <small>${p.kind}</small></h3>
<div class="k-row"><div class="k-spec" data-spec="${p.id}"${f?.ctx ? ` style="${esc(Object.entries(f.ctx).map(([k, v]) => `${k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}:${v}`).join(';'))}"` : ''}>${f ? f.html : ''}</div><div class="k-pics">${pics}</div></div>
<p class="k-states">${stateRow}</p>
${pair.map(x => `<p class="k-pair"><b>Two versions, both kept:</b> <code>${esc(x.a)}</code> and <code>${esc(x.b)}</code>: ${esc(x.note)}.</p>`).join('')}
<details><summary>${names.length} classes · found on: ${esc((f?.scenes ?? []).join(', ') || 'none')} · used by ${use[p.id].length} files</summary><p class="k-small"><b>Used in:</b> ${use[p.id].map(esc).join(', ') || 'none found'}</p><p class="k-small"><b>Classes:</b> ${names.map(n => `<code>.${esc(n)}</code>`).join(' ')}</p></details></section>`;
  }).join('\n');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Kit of parts</title>${css}
<style>html,body{height:auto;overflow:auto}body{padding:32px;max-width:1280px;margin:auto;background:var(--win)}
body>h1{font-size:var(--t1)}body>h2{margin-top:48px;border-bottom:1px solid var(--line);padding-bottom:8px}body>h3,.k-part>h3{margin:24px 0 8px;font-size:var(--t2)}.k-part>h3 small{color:var(--faint);font-weight:400;margin-left:8px}
.k-toks{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px}.k-tok{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;padding:8px;border:1px solid var(--line);border-radius:6px}.k-tok small{color:var(--faint);flex-basis:100%;word-break:break-all}
.k-sw{width:28px;height:28px;border-radius:6px;border:1px solid var(--line2);display:inline-block}.k-bar{height:12px;background:var(--acc);display:inline-block}.k-rad{width:28px;height:28px;border:2px solid var(--acc);display:inline-block}
.k-part{border:1px solid var(--line);border-radius:8px;padding:16px;margin:16px 0;background:var(--surf)}.k-row{display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start}.k-spec{min-width:160px;max-width:520px;padding:16px;background:var(--win);border:1px dashed var(--line2);overflow:auto;max-height:260px;position:relative;transform:translateZ(0);contain:paint}
.k-pics{display:flex;gap:12px;flex-wrap:wrap}.k-pics figure{margin:0}.k-pics figure img{display:block;max-width:420px;max-height:220px;border:1px solid var(--line)}.k-pics figcaption{color:var(--faint);font-size:var(--t4)}.k-states span{margin-right:12px;font-size:var(--t4)}.k-states .k-n{color:var(--faint)}.k-states .k-y{color:var(--ok)}
.k-none{color:var(--bad-text)}.k-small{font-size:var(--t4);color:var(--muted);word-break:break-word}.k-part code,.k-tok code{font-family:var(--mono);font-size:var(--t4)}.k-pair{background:var(--acc-wash);padding:8px;border-radius:6px}.k-spec *{pointer-events:none}.k-spec .oc-card,.k-spec .tb{position:static}</style></head><body>
<h1>Kit of parts</h1><p class="k-m">Taken from the page as it is today. Nothing here is designed: each part is drawn by the page's own CSS, each picture is a crop of the running page, and nothing of today's look is left outside a part. The page has one theme, dark; there is no light theme to show. Desktop is 1440 wide, the phone and Mac window use the same parts at 390 and 1360.</p>
<h2>Tokens</h2>${tokenHtml}
<h2>Parts</h2>${partHtml}
<h2>Held by no part</h2><p id="unheld">${unheldClasses(cls).length ? unheldClasses(cls).map(c => `<code>.${esc(c)}</code>`).join(' ') : 'Nothing: every class of the CSS belongs to a part above.'}</p>
</body></html>`;
}

if (isMain(import.meta.url)) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'held') { const u = unheldClasses(); console.log(u.length ? u.join('\n') : ''); process.exit(u.length ? 1 : 0); }
  else if (cmd === 'build' && arg) { const r = await build(arg); console.log(JSON.stringify({ ...r, mismatched: r.mismatched.length, unheld: r.unheld.length })); console.log(r.mismatched.join('\n')); }
  else { console.error('usage: kit.mjs held | build <dir>'); process.exit(2); }
}
