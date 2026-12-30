// The ticket side panel at 1000, 1200 and 1440 px: every tab is inside the strip, the Tickets table fits the panel and a run reads on one line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };

test('the ticket side panel shows every tab and every run on one line', { skip: !chrome && 'no Chrome here', timeout: 180000 }, async () => {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'sheet-fit-'));
  const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--no-startup-window', '--disable-gpu', '--no-first-run', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const wsUrl = await new Promise((ok, no) => { let b = ''; proc.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', () => no(new Error('Chrome ended'))); });
    const sock = new WebSocket(wsUrl);
    await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
    let n = 0; const wait = new Map();
    sock.onmessage = e => { const m = JSON.parse(e.data); const f = wait.get(m.id); wait.delete(m.id); if (typeof f === "function") f(m); };
    const send = (method, params = {}, sessionId) => new Promise(r => { const id = ++n; wait.set(id, r); sock.send(JSON.stringify({ id, method, params, sessionId })); });
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const evalIn = async expr => (await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
    for (const w of [1000, 1200, 1440]) {
      await s('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
      await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo#/graph/@games/~/OF-40` });
      await evalIn(`new Promise(r => { const t0 = Date.now(); const k = () => document.querySelector('.gside .ptabs') || Date.now() - t0 > 20000 ? r() : setTimeout(k, 100); k(); })`);
      await evalIn(`[...document.querySelectorAll('.gside .ptabs a')].find(a => a.textContent.trim().startsWith('Tickets'))?.click()`);
      await new Promise(r => setTimeout(r, 700));
      const r = await evalIn(`(() => {
        const g = document.querySelector('.gside'), gr = g.getBoundingClientRect(), nav = g.querySelector('.ptabs'), nr = nav.getBoundingClientRect();
        const tabs = [...nav.querySelectorAll('a')].map(a => { const b = a.getBoundingClientRect(); return { t: a.textContent.trim(), cut: b.left < nr.left - 0.5 || b.right > nr.right + 0.5, sw: a.scrollWidth > a.clientWidth + 1 }; });
        const cut = [...g.querySelectorAll('table.tk th, table.tk td, .filters .chip')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > gr.right + 0.5; }).map(e => e.textContent.trim());
        const body = g.querySelector('.split > .body');
        const heads = [...g.querySelectorAll('table.tk th')].map(th => { const rg = document.createRange(); rg.selectNodeContents(th); return { t: th.textContent.trim(), one: rg.getBoundingClientRect().height < (parseFloat(getComputedStyle(th).lineHeight) || 20) * 1.5 }; });
        const runs = [...g.querySelectorAll('td.rn')].map(td => { const rg = document.createRange(); rg.selectNodeContents(td); return rg.getBoundingClientRect().height < (parseFloat(getComputedStyle(td).lineHeight) || 20) * 1.5; });
        return { heads, tabs, cut, hscroll: body.scrollWidth > body.clientWidth, runs, stripScroll: nav.scrollWidth > nav.clientWidth };
      })()`);
      assert.ok(r.tabs.some(x => x.t.startsWith('Chat')), `${w}: the Chat tab is drawn`);
      for (const t of r.tabs) assert.ok(!t.cut && !t.sw, `${w}: tab "${t.t}" is fully inside the strip`);
      assert.ok(!r.stripScroll, `${w}: the strip does not scroll`);
      assert.deepEqual(r.cut, [], `${w}: nothing of the table or chips runs past the panel`);
      assert.ok(!r.hscroll, `${w}: the Tickets tab has no sideways scroll`);
      for (const h of r.heads) assert.ok(h.one, `${w}: the "${h.t}" column head is on one line`);
      assert.ok(r.runs.length && r.runs.every(Boolean), `${w}: every Runs cell is on one line`);
    }
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temp */ } }
});
