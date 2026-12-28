// At 1440 px the question page keeps its text and option cards narrower than the set limit, and the top bar marks the tab
// you came from (not always Graph). The real app (web/index.html on the ?demo engine) in headless Chrome. Skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/local/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };


test('at 1440 px the question page keeps its text narrower than the limit and marks the tab you came from', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'q-wide-'));
  const proc = spawn(chrome, ['--headless=new', '--no-startup-window', '--no-sandbox', '--disable-gpu', '--no-first-run', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const wsUrl = await new Promise((ok, no) => { let b = ''; proc.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', () => no(new Error(`Chrome ended: ${b.slice(0, 300)}`))); });
    const sock = new WebSocket(wsUrl);
    await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
    let n = 0; const wait = new Map();
    sock.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id); };
    const send = (method, params = {}, sessionId) => new Promise(r => { const id = ++n; wait.set(id, r); sock.send(JSON.stringify({ id, method, params, sessionId })); });
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const evalIn = async expr => (r => r.result?.result?.value ?? console.error(JSON.stringify(r.result?.exceptionDetails?.exception?.description)))(await s("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }));
    const settle = ms => evalIn(`new Promise(r => setTimeout(r, ${ms}))`);
    await s('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo#/learning` });
    await settle(1500);
    await evalIn(`location.hash = '#/needs/OF-46'`);
    await evalIn(`new Promise(r => { const t0 = Date.now(); const k = () => document.querySelector('.dec .qopts .opw') || Date.now() - t0 > 8000 ? r() : setTimeout(k, 100); k(); })`);
    await settle(300);
    const m = await evalIn(`(() => ({ marked: [...document.querySelectorAll('#tabs a[aria-current]')].map(a => a.textContent.trim()),
      text: document.querySelector('.dec .dq h1').getBoundingClientRect().width, opts: document.querySelector('.dec .qopts').getBoundingClientRect().width,
      lines: [...document.querySelectorAll('.dec .qtext, .dec .ctx, .dec .dq h1.long')].map(e => {
        const out = [], w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        for (let t; (t = w.nextNode());) { const tops = new Map(); const r = document.createRange();
          for (let i = 0; i < t.length; i++) { r.setStart(t, i); r.setEnd(t, i + 1); const q = r.getClientRects()[0]; if (!q || !q.width) continue; const k = Math.round(q.top); tops.set(k, (tops.get(k) ?? 0) + 1); }
          out.push(...tops.values()); }
        return { cls: e.className || e.tagName, counts: out };
      }) }))()`);
    assert.deepEqual(m.marked, ['Learning'], 'the tab you came from is marked');
    assert.ok(m.opts <= 960, `the option cards stay within 960 px (are ${m.opts})`);
    assert.ok(m.lines.some(p => p.cls.includes('qtext')), 'the question text is on the page');
    for (const p of m.lines) assert.ok(Math.max(0, ...p.counts) <= 80, `${p.cls} holds at most 80 characters on a line (longest ${Math.max(0, ...p.counts)})`);
    assert.ok(m.text <= 960, `the question text stays within 960 px (is ${m.text})`);
  } finally { proc.kill(); srv.close(); await new Promise(r => setTimeout(r, 500)); rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); }
});
