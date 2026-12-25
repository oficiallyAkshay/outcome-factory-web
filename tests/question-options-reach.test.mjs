// At phone width every option of a question can be seen and picked: the real app (web/index.html on the ?demo engine) in
// headless Chrome at 390 x 844, a question grown to 8 options, turned with real mouse wheel events. Each option shows whole above
// the answer bar at some point of the scroll, the page never scrolls sideways, and a real click on the last option picks it.
// (At 390 px the bar covered options 3 to 8 and nothing on the page scrolled.) The test skips where no Chrome is installed.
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
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };

// The demo question has 4 options; copies go first, so the real options (and the one clicked) are the last ones.
const GROW = `(() => { const g = document.querySelector('.dec .qopts'), first = g.querySelector('.opw'), n = g.querySelectorAll('.opw').length;
  for (let i = n; i < 8; i++) g.insertBefore(first.cloneNode(true), first); return g.querySelectorAll('.opw').length; })()`;
// Which options show whole: inside the scroll box, below the top bar and above the answer bar.
const SEEN = `(() => { const d = document.querySelector('.dec'), bar = document.querySelector('.dec .qans').getBoundingClientRect(), box = d.getBoundingClientRect();
  return { seen: [...d.querySelectorAll('.qopts .op')].map(o => { const r = o.getBoundingClientRect(); return r.top >= box.top - 0.5 && r.bottom <= Math.min(bar.top, box.bottom) + 0.5; }),
    wide: [d.scrollWidth, d.clientWidth] }; })()`;

test('at 390 px every option of an 8-option question shows above the answer bar by scrolling, and the last one can be picked', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'q-reach-'));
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
    const settle = ms => evalIn(`new Promise(r => setTimeout(r, ${ms}))`);
    await s('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo#/needs/OF-46` });
    await evalIn(`new Promise(r => { const t0 = Date.now(); const k = () => document.querySelector('.dec .qopts .opw') || Date.now() - t0 > 8000 ? r() : setTimeout(k, 100); k(); })`);
    assert.equal(await evalIn(GROW), 8, 'the question shows 8 options');
    await settle(200);

    const ever = Array(8).fill(false), wide = [];
    for (let turn = 0; turn <= 24 && !ever.every(Boolean); turn++) {
      if (turn) await s('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 195, y: 400, deltaX: 0, deltaY: 120 });
      await settle(400);
      const m = await evalIn(SEEN);
      wide.push(m.wide);
      m.seen.forEach((v, i) => { ever[i] ||= v; });
    }
    assert.deepEqual(ever.map((v, i) => v || `option ${i + 1} never shows whole above the answer bar`), Array(8).fill(true));
    for (const [sw, cw] of wide) assert.ok(sw <= cw, `no sideways scroll (content ${sw}px in ${cw}px)`);

    // The scroll stops once every option has shown, so the last one shows above the bar: a real click on it picks it.
    const at = await evalIn(`(() => { const o = [...document.querySelectorAll('.dec .qopts .op')].at(-1).getBoundingClientRect(); return [o.left + o.width / 2, o.top + o.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await s('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
    await settle(300);
    assert.equal(await evalIn(`[...document.querySelectorAll('.dec .qopts .op')].at(-1).getAttribute('aria-checked')`), 'true', 'the last option is picked');
    sock.close();
  } finally { // a helper of Chrome can still write to its profile after Chrome ends; a temp folder left behind is harmless
    const ended = proc.exitCode !== null ? null : new Promise(r => { proc.once('exit', r); setTimeout(r, 5000); });
    proc.kill(); await ended; srv.close();
    try { rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
});
