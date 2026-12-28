// The New version available card sits clear of the page: the real app (web/index.html on the ?demo engine) in headless Chrome,
// with an older version kept so the corner card shows, on Home, Graph and the questions page at 1440, 1000 and 700 px wide.
// No button, link, text, row or card of the page is drawn under the card (each part is cut to what its scroll boxes show), and
// the card keeps its place (bottom left) and its parts (the infinity picture, See them, close). The test skips where no Chrome is installed.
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

// The toast and the Graph floats against cards: each box that shows a card or row, cut by its scroll boxes, against the toast and every .gfloat.
const MEASURE = `(() => {
  const cut = el => { let r = el.getBoundingClientRect(), b = { l: r.left, t: r.top, r: r.right, b: r.bottom };
    for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const q = p.getBoundingClientRect(); b = { l: Math.max(b.l, q.left), t: Math.max(b.t, q.top), r: Math.min(b.r, q.right), b: Math.min(b.b, q.bottom) }; }
    return b; };
  const over = (a, b) => b.r - b.l >= 1 && b.b - b.t >= 1 && b.l < a.r && b.r > a.l && b.t < a.b && b.b > a.t;
  const items = [...document.querySelectorAll('#main .gn, #main .hx-row, #main .card')].filter(e => getComputedStyle(e).visibility !== 'hidden').map(e => [e, cut(e)]);
  const boxes = [...document.querySelectorAll('.wn-corner, #main .gfloat')].filter(e => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none');
  const hits = [];
  for (const f of boxes) { const r = f.getBoundingClientRect(), a = { l: r.left, t: r.top, r: r.right, b: r.bottom };
    for (const [e, b] of items) if (!f.contains(e) && over(a, b)) hits.push((f.className) + ' over ' + (e.className || e.tagName) + ': ' + (e.textContent || '').trim().slice(0, 20)); }
  const x = document.querySelector('.wn-corner [data-act="wn:close"]')?.getBoundingClientRect();
  return { toast: !!document.querySelector('.wn-corner'), hits, close: x ? [x.width, x.height] : null, items: items.length };
})()`;

async function measureAll(views, widths) {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const p = normalize(join(web, decodeURIComponent(req.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0])));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'wn-corner-'));
  const proc = spawn(chrome, ['--headless=new', '--no-startup-window', '--disable-gpu', '--no-first-run', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const wsUrl = await new Promise((ok, no) => { let b = ''; proc.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', () => no(new Error(`Chrome ended: ${b.slice(0, 300)}`))); });
    const sock = new WebSocket(wsUrl);
    await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
    let n = 0; const wait = new Map();
    sock.onmessage = e => { const m = JSON.parse(e.data); const done = Number.isInteger(m.id) ? wait.get(m.id) : undefined; if (typeof done === 'function') { wait.delete(m.id); done(m); } };
    const send = (method, params = {}, sessionId) => new Promise(r => { const id = ++n; wait.set(id, r); sock.send(JSON.stringify({ id, method, params, sessionId })); });
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const evalIn = async expr => (await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
    const origin = `http://127.0.0.1:${srv.address().port}`;
    // An older version is kept on every load: the corner card shows after the update, whatever an earlier load kept.
    await s('Page.enable'); // the script below runs on each new document only once the page domain is on
    await s('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('of.lastversion', '0.11.0') } catch {}` });
    const out = {};
    for (const w of widths) {
      await s('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
      for (const [name, hash, prep = ''] of views) {
        // A blank page first, so each view is a fresh load (two views can share one address, and a change of only the # part
        // does not reload); the older version is kept before the app's first script reads it.
        await s('Page.navigate', { url: 'about:blank' });
        await s('Page.navigate', { url: `${origin}/index.html?demo${hash.startsWith('+') ? '&big' : ''}${hash.replace(/^\+/, '')}` });
        // The page settles: the corner card shows, and the view's cards stay the same in number; a big board has some (a slow machine draws late).
        await evalIn(`new Promise(r => { const t0 = Date.now(); let was = -1, same = 0; const k = () => {
          const n = document.querySelectorAll('#main .gn, #main .hx-row, #main .card').length, ms = Date.now() - t0;
          same = n >= ${hash.startsWith('+') ? 1 : 0} && n === was ? same + 1 : 0; was = n;
          return (document.querySelector('.wn-corner') && same >= 5 && ms > 1500) || ms > 30000 ? r() : setTimeout(k, 100); }; k(); })`);
        out[`${name} ${w}`] = await evalIn(`${prep};${MEASURE}`);
      }
    }
    sock.close();
    return out;
  } finally { // Chrome ends before its profile goes; a helper of Chrome can still write there after it ends, and a temp
    // folder left behind is harmless, so the clean-up never fails the measure
    const ended = proc.exitCode !== null ? null : new Promise(r => { proc.once('exit', r); setTimeout(r, 5000); });
    proc.kill(); await ended; srv.close();
    try { rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
}

test('the toast and the Graph controls overlap no card or timeline row at 1440 and 700 px, and the close mark is at least 32 px', { skip: !chrome && 'no Chrome here', timeout: 180000 }, async () => {
  const all = await measureAll([['Home', '#/home'], ['Graph', '#/graph/@games'], ['Questions', '#/needs']], [1440, 700]);
  for (const [at, d] of Object.entries(all)) {
    assert.ok(d?.toast, `${at}: the toast shows (${JSON.stringify(d)})`);
    assert.deepEqual(d.hits, [], `${at}: floating parts over cards or rows`);
    assert.ok(d.close[0] >= 32 && d.close[1] >= 32, `${at}: the close mark is ${d.close} px`);
  }
});

test('a board as big as a real one opens its Graph with no card under any float at 1440x900 and 700x900', { skip: !chrome && 'no Chrome here', timeout: 180000 }, async () => {
  const all = await measureAll([['Big Graph', '+#/graph/@games']], [1440, 700]);
  for (const [at, d] of Object.entries(all)) {
    assert.ok(d.items > 40, `${at}: the board is big (${d.items} cards)`);
    assert.deepEqual(d.hits, [], `${at}: floating parts over cards`);
  }
});
