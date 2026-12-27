// A watched Done-when line in the graph's outcome pane (400 px wide, the ?demo engine, headless Chrome) keeps its value
// '54 fps of 60 fps' in at most two rows. Before: the value column was squeezed to nothing and drew one word per row. Skips with no Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const chrome = [process.env.CHROME, process.env.CHROME_BIN, '/usr/local/bin/chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const READ = `(() => {
  const l = [...document.querySelectorAll('.gside .dw')].find(d => /Holds 60 fps/.test(d.textContent));
  const v = l?.querySelector('.val');
  if (!v) return null;
  const r = document.createRange(); r.selectNodeContents(v);
  const rows = new Set([...r.getClientRects()].filter(x => x.width > 0).map(x => Math.round(x.top)));
  return { text: v.textContent.replace(/\\s+/g, ' ').trim(), rows: rows.size, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
})()`;

async function read(hash) {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'dw-val-'));
  const proc = spawn(chrome, ['--headless=new', '--no-startup-window', '--disable-gpu', '--no-first-run', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
    const evalIn = async expr => (await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
    await s('Emulation.setDeviceMetricsOverride', { width: 400, height: 844, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo${hash}` });
    await evalIn(`new Promise(r => { const t0 = Date.now(); const open = ${JSON.stringify(hash.includes('/~/'))}; let still = 0; const k = () => { const g = document.querySelector('.gside'); still = g && !g.getAnimations().length ? still + 1 : 0; document.querySelectorAll('.gn.outcome').length && (!open || still >= 5) && Date.now() - t0 > 1500 || Date.now() - t0 > 20000 ? r() : setTimeout(k, 100); }; k(); })`);
    return await evalIn(READ);
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the profile is left to the temp folder */ } }
}

test('a watched Done-when value stays in at most two rows at 400 px', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  const r = await read('#/graph/@games/~/OF-40');
  assert.ok(r, 'the watched line is in the pane');
  assert.match(r.text, /^54 fps of 60 fps$/);
  assert.ok(r.rows <= 2, `the value "${r.text}" draws ${r.rows} rows`);
  assert.equal(r.wide, 0, 'no sideways scroll');
});
