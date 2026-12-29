// The tab strip of the Graph's outcome pane (400 px wide) keeps every label on one line and every tab reachable,
// with a Needs you tab and its count. Static part: the base strip rules forbid wrapping and scroll sideways.
// Browser part: the real app in headless Chrome, skipped with no Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const css = readFileSync(join(web, 'app.css'), 'utf8');
const rule = sel => (css.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.\[\]]/g, '\\$&')}\\s*\\{([^}]*)\\}`)) ?? [])[1] ?? '';

test('the base tab strip never wraps a label, never hides a scrollbar and lets tabs shrink', () => {
  assert.match(rule('.ptabs'), /flex:\s*none|flex-shrink:\s*0/, 'the strip keeps its full height in the pane column');
  assert.match(rule('.ptabs a'), /white-space:\s*nowrap/, 'a tab label stays on one line');
  assert.doesNotMatch(rule('.ptabs'), /overflow-x|scrollbar-width/, 'no hidden scrollbar covers a cut strip');
  assert.match(rule('.ptabs a'), /flex:\s*0 1 auto/, 'a tab may shrink');
});

const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const READ = `(() => {
  const nav = document.querySelector('.gside .ptabs'); if (!nav) return null;
  const tabs = [...nav.querySelectorAll('a')].map(a => ({ t: a.textContent.trim(), h: Math.round(a.getBoundingClientRect().height), lh: parseFloat(getComputedStyle(a).lineHeight) || 0 }));
  const cs = getComputedStyle(nav), pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const hits = [...nav.querySelectorAll('a')].map(a => { a.scrollIntoView({ inline: 'center', block: 'nearest' }); const r = a.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === a; });
  return { tabs, hits, strip: nav.getBoundingClientRect().height, pad, needs: tabs.some(x => x.t.startsWith('Needs you')), scroll: nav.scrollWidth > nav.clientWidth };
})()`;

test('at a 400 px pane no tab label spans two lines', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'pane-tabs-'));
  const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--no-startup-window', '--disable-gpu', '--no-first-run', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const wsUrl = await new Promise((ok, no) => { let b = ''; proc.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', () => no(new Error('Chrome ended'))); });
    const sock = new WebSocket(wsUrl);
    await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
    let n = 0; const wait = new Map();
    sock.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id); };
    const send = (method, params = {}, sessionId) => new Promise(r => { const id = ++n; wait.set(id, r); sock.send(JSON.stringify({ id, method, params, sessionId })); });
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const evalIn = async expr => (await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
    await s('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo#/graph/@games/~/OF-40` });
    await evalIn(`new Promise(r => { const t0 = Date.now(); const k = () => document.querySelector('.gside .ptabs') || Date.now() - t0 > 20000 ? r() : setTimeout(k, 100); k(); })`);
    await evalIn(`(() => { const g = document.querySelector('.gside'); g.style.width = '400px'; g.style.flex = 'none'; })()`);
    await new Promise(r => setTimeout(r, 500));
    const r = await evalIn(READ);
    assert.ok(r, 'the pane draws its tab strip');
    assert.ok(r.needs, 'a Needs you tab with its count is present');
    assert.ok(!r.scroll, 'the strip needs no scrolling');
    assert.ok(r.tabs.length >= 5, `all tabs are drawn (${r.tabs.length})`);
    const tall = Math.max(...r.tabs.map(x => x.h));
    assert.ok(r.strip >= r.pad + tall, `the strip is as tall as its padding plus a tab (${r.strip} px)`);
    r.hits.forEach((ok, i) => assert.ok(ok, `a click at the centre of tab "${r.tabs[i].t}" lands on it`));
    for (const t of r.tabs) assert.ok(t.h < t.lh * 1.8, `tab "${t.t}" stays on one line (${t.h} px high)`);
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temp */ } }
});
