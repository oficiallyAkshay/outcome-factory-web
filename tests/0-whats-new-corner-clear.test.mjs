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

// What lies under the card: every part of #main that shows something (text, a control, a card), cut to the boxes that clip it.
const MEASURE = `(() => {
  const card = document.querySelector('.wn-corner');
  if (!card) return { card: null };
  const c = card.getBoundingClientRect(), hits = [];
  const cut = el => { let r = el.getBoundingClientRect(), b = { l: r.left, t: r.top, r: r.right, b: r.bottom };
    for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p);
      if (s.overflowX === 'visible' && s.overflowY === 'visible' && p.id !== 'main') continue;
      const q = p.getBoundingClientRect(); b = { l: Math.max(b.l, q.left), t: Math.max(b.t, q.top), r: Math.min(b.r, q.right), b: Math.min(b.b, q.bottom) }; }
    return b; };
  for (const el of document.querySelectorAll('#main *')) {
    const s = getComputedStyle(el); if (s.visibility === 'hidden' || +s.opacity === 0) continue;
    const shows = /^(BUTTON|A|INPUT|TEXTAREA|SELECT|IMG|SVG)$/i.test(el.tagName) || [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!shows) continue;
    const b = cut(el); if (b.r - b.l < 1 || b.b - b.t < 1) continue;
    if (b.l < c.right && b.r > c.left && b.t < c.bottom && b.b > c.top) hits.push((el.className && String(el.className) || el.tagName) + ': ' + (el.textContent || '').trim().slice(0, 30));
  }
  return { card: [c.left, c.top, c.right, c.bottom], hits, view: [innerWidth, innerHeight], hash: location.hash,
    parts: { pic: !!card.querySelector('.wn-thumb img[src$="whats-new.webp"]'), see: card.querySelector('[data-act="wn:open"]')?.textContent.trim(), close: !!card.querySelector('[data-act="wn:close"]') } };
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
    sock.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id); };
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
        await s('Page.navigate', { url: `${origin}/index.html?demo${hash}` });
        // The page settles: the card shows and the view has drawn.
        await evalIn(`new Promise(r => { const t0 = Date.now(); const k = () => (document.querySelector('.wn-corner') && document.querySelector('#main').children.length && Date.now() - t0 > 1500) || Date.now() - t0 > 8000 ? r() : setTimeout(k, 100); k(); })`);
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

test('the New version available card covers no button, row name or card on Home, Graph, Learning and the questions page at 390, 768 and 1500 px', { skip: !chrome && 'no Chrome here', timeout: 180000 }, async () => {
  // The live board has more work streams than the demo: Home is also measured with ten rows, so its list runs past the card.
  const moreRows = `{ const r = document.querySelector('#main .hx-row[data-ws]'); for (let i = 0; i < 7; i++) r.parentElement.append(r.cloneNode(true)); }`;
  const all = await measureAll([['Home', '#/home'], ['Home with ten rows', '#/home', moreRows], ['Graph', '#/graph/@games'], ['Questions', '#/needs'], ['Learning', '#/learning']], [390, 768, 1500]);
  for (const [at, d] of Object.entries(all)) {
    assert.ok(d?.card, `${at}: the corner card shows (${JSON.stringify(d)})`);
    assert.deepEqual(d.parts, { pic: true, see: 'See them', close: true }, `${at}: the card keeps its picture, See them and close`);
    assert.ok(d.card[0] <= 24 && d.view[1] - d.card[3] <= 24, `${at}: the card keeps its place at the bottom left (${d.card})`);
    assert.deepEqual(d.hits, [], `${at} (${d.hash}): parts of the page under the card`);
  }
});
