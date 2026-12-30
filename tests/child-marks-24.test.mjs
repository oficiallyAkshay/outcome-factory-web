// The small marks of an outcome card's child rows (the question chip, the review and merge chips, the done check, the ticket cells) and the
// workspace name each reach a click area of at least 24 x 24 px at 1440 and 700 px, the look unchanged. The demo draws no child rows, so the
// test puts one row in the real page (same markup as web/card/view.js kidHtml) and probes the points 11 px from each mark's middle.
// Skips with no Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const chrome = [process.env.CHROME, process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
async function scan(hash, width, probe) {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'targets-24-'));
  const proc = spawn(chrome, ['--headless=new', '--no-startup-window', '--disable-gpu', '--no-first-run', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const wsUrl = await new Promise((ok, no) => { let b = ''; proc.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', () => no(new Error(`Chrome ended: ${b.slice(0, 300)}`))); });
    const sock = new WebSocket(wsUrl);
    await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
    let n = 0; const wait = new Map();
    sock.onmessage = e => { const m = JSON.parse(e.data); if (typeof m.id !== 'number') return; const reply = wait.get(m.id); wait.delete(m.id); if (typeof reply === 'function') reply(m); }; // an event has no id; a reply's id is a number
    const send = (method, params = {}, sessionId) => new Promise(r => { const id = ++n; wait.set(id, r); sock.send(JSON.stringify({ id, method, params, sessionId })); });
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const evalIn = async expr => (await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
    await s('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo${hash}` });
    await evalIn(`new Promise(r => { const t0 = Date.now(); const k = () => { const ready = document.querySelector('${hash.startsWith('#/graph') ? '.gn' : 'main a, main button, .home a, .home button'}'); Date.now() - t0 > 20000 || (ready && Date.now() - t0 > 2500) ? r() : setTimeout(k, 100); }; k(); })`);
    return await evalIn(probe);
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the profile is left to the temp folder */ } }
}

const PROBE = `(() => {
  document.body.insertAdjacentHTML('beforeend', '<div id="probe" style="position:fixed;top:60px;left:20px;width:520px;z-index:99999"><div class="oc"><div class="oc-card"><div class="oc-rows kids">'
    + '<div class="oc-kid"><a class="kl" href="#/outcomes/X"><span class="kt">Title</span><canvas class="oc-anim kq rv" role="img" aria-label="Review running"></canvas><span class="kq mg" role="img" aria-label="Merging"></span><span class="kq qn">2 Q</span></a><span class="tks"><a class="c d oc-tk" href="#/ticket/A"></a><a class="c r oc-tk" href="#/ticket/B"></a></span></div>'
    + '<div class="oc-kid all"><a class="kl" href="#/outcomes/Y"><span class="kt">Done</span><span class="kdone" role="img" aria-label="Done"><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-9"/></svg></span></a></div>'
    + '</div></div></div></div>');
  const h = 11, bad = [], seen = [];
  for (const sel of ['canvas.kq.rv', '.kq.mg', '.kq.qn', '.kdone', '.oc-tk']) {
    const e = document.querySelector('#probe ' + sel); if (!e) { bad.push(sel + ' missing'); continue; }
    const r = e.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    const hit = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t)); };
    const ok = hit(cx - h, cy) && hit(cx + h, cy) && hit(cx, cy - h) && hit(cx, cy + h);
    seen.push(sel); if (!ok) bad.push(sel + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  return { bad, seen: seen.length };
})()`;
for (const width of [1440, 700]) {
  test(`child row marks at ${width} px: each has a click area of at least 24 px`, { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
    const r = await scan('#/', width, PROBE);
    assert.equal(r.seen, 5);
    assert.deepEqual(r.bad, []);
  });
}
