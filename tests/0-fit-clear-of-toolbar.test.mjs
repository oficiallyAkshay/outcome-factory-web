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
// Wait until the graph's top card stands still, then name a point on a card. A slow machine draws late, so each step waits for
// what it needs, never for a fixed time.
const STILL = `(async () => {
  ${R}
  const top = () => { const e = [...document.querySelectorAll('.gn.outcome')].sort((a, b) => R(a).top - R(b).top)[0]; return e && R(e); };
  let was = '', same = 0;
  for (let i = 0; i < 300 && same < 5; i++) { const r = top(), now = r ? [r.left, r.top, r.width].join() : ''; same = now && now === was ? same + 1 : 0; was = now; await ${nap(100)}; }
  // A point where a press reaches a card: before Fit, a card can lie under the toolbar, and a press there hits the toolbar.
  for (const e of document.querySelectorAll('.gn.outcome')) { const r = R(e);
    for (let y = r.top + 12; y < r.bottom - 4; y += 12) { const x = (r.left + r.right) / 2; if (document.elementFromPoint(x, y)?.closest('.gn.outcome') === e) return { x, y }; } }
  return null;
})()`;
const SIGN_ON = `document.querySelector('[data-act="gsign"]').click()`;
const HELD = `(async () => { for (let i = 0; i < 40 && !document.querySelector('.gsignz b'); i++) await ${nap(100)}; return !!document.querySelector('.gsignz b'); })()`;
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
    await evalIn(STILL);
    if (sign) await evalIn(SIGN_ON);
    // A press that lands while the card still moves misses it: the place is read again and pressed again, until the sign holds.
    for (let k = 0, held = !sign; k < 5 && !held; k++) {
      const at = await evalIn(STILL);
      assert.ok(at, 'a card can be pressed');
      for (const type of ['mousePressed', 'mouseReleased']) { await s('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 }); await new Promise(r => setTimeout(r, 50)); }
      held = await evalIn(HELD);
    }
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
