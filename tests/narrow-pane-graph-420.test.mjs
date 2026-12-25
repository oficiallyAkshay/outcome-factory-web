// At 420 px an open outcome's pane takes the full width and the graph's tool bar hides (stage 1), and the graph opens with a card
// in the window (stage 2): the real app (web/index.html on the ?demo engine) in headless Chrome. Before: the pane was 260 px
// wide beside a 136 px tool bar, and the first view of the graph put every outcome card mostly left of the window. Skips with no Chrome.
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
  const side = document.querySelector('.gside')?.getBoundingClientRect(), bar = document.querySelector('.gbar');
  const cards = [...document.querySelectorAll('.gn.outcome')].map(e => e.getBoundingClientRect());
  return { vw: document.documentElement.clientWidth, side: side ? [Math.round(side.left), Math.round(side.width)] : null, bar: bar ? getComputedStyle(bar).display : null,
    cards: cards.length, shown: cards.filter(r => (r.left + r.right) / 2 > 0 && (r.left + r.right) / 2 < innerWidth && r.bottom > 0 && r.top < innerHeight).length, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
})()`;

async function read(hash) {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'narrow-420-'));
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
    await s('Emulation.setDeviceMetricsOverride', { width: 420, height: 844, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo${hash}` });
    await evalIn(`new Promise(r => { const t0 = Date.now(); const open = ${JSON.stringify(hash.includes('/~/'))}; let still = 0; const k = () => { const g = document.querySelector('.gside'); still = g && !g.getAnimations().length ? still + 1 : 0; document.querySelectorAll('.gn.outcome').length && (!open || still >= 5) && Date.now() - t0 > 1500 || Date.now() - t0 > 20000 ? r() : setTimeout(k, 100); }; k(); })`);
    return await evalIn(READ);
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the profile is left to the temp folder */ } }
}

test('at 420 px an open outcome fills the window width and the tool bar hides', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  const r = await read('#/graph/@games/~/OF-40');
  assert.equal(r.vw, 420);
  assert.deepEqual(r.side, [0, 420], 'the pane starts at the left edge and is as wide as the window');
  assert.equal(r.bar, 'none', 'the tool bar hides');
  assert.equal(r.wide, 0, 'no sideways scroll');
});

test('at 420 px a card shows when the graph opens, with the pane open or not', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  for (const hash of ['#/graph/@games', '#/graph/@games/~/OF-40']) {
    const r = await read(hash);
    assert.ok(r.cards > 0, `${hash}: the graph draws its cards`);
    assert.ok(r.shown >= 1, `${hash}: at least one card has its middle in the window (${r.shown} of ${r.cards})`);
  }
});
