// The engine-error screen in the real page: web/index.html on a static server with no engine behind it (every /api route answers 404),
// in headless Chrome at 1440 and 700 px. The page shows one status pill and says what to do: start the engine or check its address, then try again.
// The test skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/usr/local/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const shots = process.env.ENGINE_ERROR_SHOTS; // a folder: the page is also saved there as a picture

// What the reader sees: every status pill that shows, and the text of the main page.
const READ = `(() => {
  const shown = el => { const s = getComputedStyle(el), r = el.getBoundingClientRect(); return !el.hidden && s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const pills = [...document.querySelectorAll('.pill')].filter(shown).map(p => p.textContent.trim());
  const text = document.body.innerText;
  return { pills, text, retry: document.querySelector('[data-act="retry"]')?.textContent.trim(), bare: !!document.querySelector('[data-act="retry"] kbd') };
})()`;

async function run(widths) {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const path = decodeURIComponent(req.url.split('?')[0]);
      const p = normalize(join(web, path === '/' ? 'index.html' : path));
      if (path.startsWith('/api/') || !p.startsWith(web) || !existsSync(p)) { res.writeHead(404, { 'content-type': 'application/json' }); return res.end('{"error":"no engine"}'); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'engine-error-'));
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
    const evalIn = async expr => (await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
    const origin = `http://127.0.0.1:${srv.address().port}`;
    await s('Page.enable');
    const out = {};
    for (const w of widths) {
      await s('Emulation.setDeviceMetricsOverride', { width: w, height: w < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: w < 500 });
      await s('Page.navigate', { url: 'about:blank' });
      await s('Page.navigate', { url: `${origin}/index.html` });
      await evalIn(`new Promise(r => { const t0 = Date.now(); const k = () => document.querySelector('[data-act="retry"]') || Date.now() - t0 > 8000 ? r() : setTimeout(k, 100); k(); })`);
      out[w] = await evalIn(READ);
      if (shots) { mkdirSync(shots, { recursive: true }); const { result } = await s('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(shots, `engine-error-${w}.png`), Buffer.from(result.data, 'base64')); }
    }
    sock.close();
    return out;
  } finally {
    const ended = proc.exitCode !== null ? null : new Promise(r => { proc.once('exit', r); setTimeout(r, 5000); });
    proc.kill(); await ended; srv.close();
    try { rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}

test('the page with no engine shows one status pill and says to start the engine or check its address', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  const all = await run([1440, 700, 390]);
  for (const [w, d] of Object.entries(all)) {
    assert.equal(d.pills.length, 1, `${w}px: one status pill, got ${JSON.stringify(d.pills)}`);
    assert.match(d.text, /Start the engine or check its address, then try again/, `${w}px: the guidance reads`);
    assert.equal(d.retry, 'Try again', `${w}px: the button is labelled in words, with no bare key`);
  }
});
