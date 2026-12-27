// Every button and link on Home, Graph and Needs (the real app on the ?demo engine, at 1440 and 700 px, headless Chrome) has a hit area of
// at least 24 x 24 px. Each control is scrolled into view before it is measured. The demo data holds a sign and idle cells, so the Remove
// the sign buttons and the top bar's slot strip, which only real data draws, are in the scan (the test checks they are).
// Left out: role=img chart marks (timeline bars, pauses, hold marks). They only show a tip and open nothing. The area counts what a click reaches: a pseudo-element that widens a control counts, so the look stays.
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
const MIN = 24;
// The controls under 24 px in a side that a click does not reach across 24 px: probe the points 12 px from the middle.
const SCAN = `(() => {
  const SEL = 'a, button, [role=button], [role=link], [role=tab], input:not([type=hidden]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
  const all = [...document.querySelectorAll('body *')].filter(e => !(e instanceof SVGElement) && !e.closest('[role=img]') && (e.matches(SEL) || getComputedStyle(e).cursor === 'pointer'));
  const mine = new Set(all), bad = [];
  const label = e => (e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).join('.') : '') + ' "' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30) + '"');
  for (const e of all) {
    if (e.parentElement?.closest && [...mine].some(o => o !== e && o.contains(e))) continue; // a part inside a control is the control's
    const cs = getComputedStyle(e);
    if (!e.checkVisibility({ checkVisibilityCSS: true, contentVisibilityAuto: true }) || cs.pointerEvents === 'none' || e.disabled) continue; // a closed menu and a hidden tip draw no target
    e.scrollIntoView({ block: 'center', inline: 'center' });
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.width >= ${MIN} && r.height >= ${MIN}) continue;
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, h = ${MIN} / 2 - 1;
    const hit = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t)); };
    const okX = r.width >= ${MIN} || (hit(cx - h, cy) && hit(cx + h, cy)), okY = r.height >= ${MIN} || (hit(cx, cy - h) && hit(cx, cy + h));
    if (!(okX && okY)) bad.push(label(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  return { bad, signs: document.querySelectorAll('button.hx-sign').length, strip: !!document.querySelector('.tb-cells:not([hidden])') };
})()`;

async function scan(hash, width) {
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
    return await evalIn(SCAN);
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the profile is left to the temp folder */ } }
}

for (const width of [1440, 700]) {
  for (const [name, hash] of [['Home', '#/'], ['Graph', '#/graph/@games'], ['Needs', '#/needs']]) {
    test(`${name} at ${width} px: every button and link has a hit area of at least ${MIN} px`, { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
      const r = await scan(hash, width);
      assert.deepEqual(r.bad, []);
      assert.ok(r.strip, 'the top bar draws its slot strip on the demo');
      if (name === 'Home') assert.ok(r.signs > 0, 'Home draws a Remove the sign button on the demo');
    });
  }
}
