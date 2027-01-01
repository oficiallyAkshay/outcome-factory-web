// The unadded stop sign, in the real app (web/index.html on the ?demo engine) in headless Chrome: the pointer travels from a card to
// the sign and the sign stays on screen with its words, and one click puts it on. Skips with no Chrome.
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
// The first outcome card that has no sign yet, once the graph stands still: where its card, its sign and its words are.
const FIND = `(async () => {
  const R = e => e.getBoundingClientRect();
  let was = '', same = 0, g = null;
  for (let i = 0; i < 300 && same < 5; i++) { g = document.querySelector('.gn.ocn:not(.signed) .oc-ghost'); const r = g && R(g.parentElement), now = r ? [r.left, r.top].join() : ''; same = now && now === was ? same + 1 : 0; was = now; await ${nap(100)}; }
  const node = g.parentElement, card = node.querySelector('.oc-card, .oc') || node, c = R(card), s = R(g.querySelector('.sign-oct'));
  return { id: node.dataset.id, card: { x: c.left + c.width / 2, y: c.top + c.height - 8 }, sign: { x: s.left + s.width / 2, y: s.top + s.height / 2 } };
})()`;
const LOOK = id => `(() => { const g = document.querySelector('.gn[data-id="${id}"] .oc-ghost'); if (!g) return null;
  const s = getComputedStyle(g), w = getComputedStyle(g, '::after'); return { opacity: +s.opacity, events: s.pointerEvents, wordsShown: w.visibility !== 'hidden' && +s.opacity > 0.3, words: g.dataset.tip, signed: !!document.querySelector('.gn[data-id="${id}"].signed') }; })()`;

test('the pointer travels from the card to the unadded sign: it stays on screen with its words, and one click adds it', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'unadded-sign-'));
  const proc = spawn(chrome, ['--headless=new', '--no-startup-window', '--disable-gpu', '--no-first-run', '--no-sandbox', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
    await s('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo#/graph/@games` });
    const evalIn = async expression => (await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
    const move = (x, y) => s('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    const at = await evalIn(FIND);
    assert.ok(at?.id, 'the graph draws an outcome with no sign');
    await move(at.card.x, at.card.y); await evalIn(nap(300));
    // Up the card's edge to the sign in small steps, reading the sign at every step.
    const steps = 30, seen = [];
    for (let i = 1; i <= steps; i++) {
      await move(at.card.x + (at.sign.x - at.card.x) * i / steps, at.card.y + (at.sign.y - at.card.y) * i / steps);
      seen.push(await evalIn(LOOK(at.id)));
    }
    assert.ok(seen.every(l => l && l.opacity > 0.3), `the sign stays on screen all the way: ${JSON.stringify(seen.map(l => l?.opacity))}`);
    await evalIn(nap(400));
    const rest = await evalIn(LOOK(at.id));
    assert.equal(rest.words, 'Add stop sign');
    assert.ok(rest.wordsShown, 'the words show with the sign');
    assert.equal(rest.signed, false);
    await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.sign.x, y: at.sign.y, button: 'left', clickCount: 1 });
    await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.sign.x, y: at.sign.y, button: 'left', clickCount: 1 });
    const done = await evalIn(`(async () => { for (let i = 0; i < 40 && !document.querySelector('.gn[data-id="${at.id}"].signed'); i++) await ${nap(100)}; return !!document.querySelector('.gn[data-id="${at.id}"].signed'); })()`);
    assert.ok(done, 'one click puts the sign on');
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* left to the temp folder */ } }
});
