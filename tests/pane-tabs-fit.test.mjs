// The Graph pane shows all five tabs whole inside the pane at 1440 px and 700 px, lined up with the pane title,
// and its title wraps in place of an ellipsis. Real app in headless Chrome, skipped with no Chrome.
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
const READ = `(() => {
  const g = document.querySelector('.gside'), nav = g.querySelector('.ptabs'), gr = g.getBoundingClientRect(), h1 = g.querySelector('h1');
  const tabs = [...nav.querySelectorAll('a')].map(a => { const r = a.getBoundingClientRect(); return { t: a.textContent.trim(), l: r.left - gr.left, r: gr.right - r.right }; });
  return { tabs, scroll: nav.scrollWidth - nav.clientWidth, left: tabs[0].l, h1Left: h1.getBoundingClientRect().left - gr.left, ellipsis: getComputedStyle(h1).textOverflow, nowrap: getComputedStyle(h1).whiteSpace };
})()`;

test('at 1440 px and 700 px all five graph pane tabs sit whole inside the pane', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'pane-fit-'));
  const proc = spawn(chrome, ['--headless=new', '--no-startup-window', '--disable-gpu', '--no-first-run', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const wsUrl = await new Promise((ok, no) => { let b = ''; proc.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', () => no(new Error('Chrome ended'))); });
    const sock = new WebSocket(wsUrl);
    await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
    let n = 0; const wait = new Map();
    sock.onmessage = e => { const m = JSON.parse(e.data); if (typeof m.id !== 'number') return; const reply = wait.get(m.id); wait.delete(m.id); if (typeof reply === 'function') reply(m); }; // an event has no id; a reply's id is a number
    const send = (method, params = {}, sessionId) => new Promise(r => { const id = ++n; wait.set(id, r); sock.send(JSON.stringify({ id, method, params, sessionId })); });
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const evalIn = async expr => (await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
    for (const w of [1440, 700]) {
      await s('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
      await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo#/graph/@games/~/OF-40` });
      await evalIn(`new Promise(r => { const t0 = Date.now(); const k = () => document.querySelector('.gside .ptabs') || Date.now() - t0 > 20000 ? r() : setTimeout(k, 100); k(); })`);
      await new Promise(r => setTimeout(r, 600));
      const r = await evalIn(READ);
      assert.equal(r.tabs.length, 5, `${w}: five tabs`);
      assert.ok(r.scroll <= 0, `${w}: the tab row does not scroll sideways (${r.scroll} px over)`);
      for (const t of r.tabs) assert.ok(t.r >= 0, `${w}: tab "${t.t}" ends inside the pane (${t.r} px to spare)`);
      assert.ok(Math.abs(r.left - r.h1Left) <= 1, `${w}: the tab row lines up with the title (${r.left} vs ${r.h1Left})`);
      assert.notEqual(r.ellipsis, 'ellipsis', `${w}: the pane title does not end in an ellipsis`);
      assert.notEqual(r.nowrap, 'nowrap', `${w}: the pane title may wrap`);
    }
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temp */ } }
});
