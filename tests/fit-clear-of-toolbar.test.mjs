// Fit (key 0) frames every card, held-zone label and frame label in the room under the graph's floating toolbar and meters panel, at
// any window width: the real app (web/index.html on the ?demo engine) in headless Chrome. Before: Fit framed the cards in the whole
// canvas, so a stop sign's 'Held:' label and the right part of a card lay under the panels. Skips with no Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/local/bin/chromium']
  .find(p => p && existsSync(p));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const nap = ms => `new Promise(r => setTimeout(r, ${ms}))`;
const R = 'const R = e => e.getBoundingClientRect();';
// Open the graph; with `sign`, switch the Stop sign mode on and name where the top card is.
const OPEN = sign => `(async () => {
  ${R}
  for (let i = 0; i < 100 && !document.querySelector('.gn.outcome'); i++) await ${nap(100)};
  await ${nap(600)};
  if (!${sign}) return null;
  document.querySelector('[data-act="gsign"]').click(); await ${nap(100)};
  const top = [...document.querySelectorAll('.gn.outcome')].sort((a, b) => R(a).top - R(b).top)[0], r = R(top);
  return { x: (r.left + r.right) / 2, y: r.top + 20 };
})()`;
// Press Fit (key 0) and read every rectangle that must stay clear of the panels.
const FIT = `(async () => {
  ${R}
  document.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true })); await ${nap(1500)};
  const panels = [...document.querySelectorAll('.gbar, .gmtrs')].filter(e => R(e).width > 0).map(R);
  const subjects = [...document.querySelectorAll('.gn.outcome, .gsignz b, .gframe .fh')].filter(e => R(e).width > 0).map(e => ({ n: e.className, r: R(e) }));
  const hit = subjects.filter(s => panels.some(p => s.r.left < p.right && p.left < s.r.right && s.r.top < p.bottom && p.top < s.r.bottom)).map(s => s.n);
  return { vw: innerWidth, panels: panels.length, subjects: subjects.length, held: document.querySelectorAll('.gsignz b').length, hit };
})()`;

async function read(width, height, sign) {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'fit-clear-'));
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
    await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo#/graph/@games` });
    const evalIn = async expression => (await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
    const at = await evalIn(OPEN(sign));
    if (at) for (const type of ['mousePressed', 'mouseReleased']) { await s('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 }); await new Promise(r => setTimeout(r, 50)); }
    if (at) await new Promise(r => setTimeout(r, 1000));
    return await evalIn(FIT);
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the profile is left to the temp folder */ } }
}

for (const [w, h] of [[1440, 900], [1000, 800]]) {
  test(`after Fit at ${w}x${h} no card or label lies under the toolbar or the meters`, { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
    const r = await read(w, h, false);
    assert.ok(r.panels >= 1 && r.subjects >= 1, `the page draws its panels and cards: ${JSON.stringify(r)}`);
    assert.deepEqual(r.hit, [], 'nothing lies under a panel');
  });
  test(`after Fit at ${w}x${h} a stop sign's Held label lies clear of the panels`, { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
    const r = await read(w, h, true);
    assert.ok(r.held >= 1, `the sign draws a Held label: ${JSON.stringify(r)}`);
    assert.deepEqual(r.hit, [], 'nothing lies under a panel');
  });
}
