// The phone's Home (views/home-phone.js) at 360, 390 and 430 px, in the real page (web/index.html on the ?demo data) in headless Chrome:
// nothing is cut off, overlaps or scrolls sideways, every control is 44 px or more and works by touch alone (a real tap opens a workstream's
// sheet, a real swipe down closes it), and the sections come in the order the owner set. Skips with no Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const chrome = [process.env.CHROME_BIN, process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/local/bin/chromium']
  .find(p => p && existsSync(p));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };

// What the page measures about itself: sideways scroll, every part's box against the window, every control's size, overlaps, cut text.
const MEASURE = `(() => {
  const vw = document.documentElement.clientWidth, root = document.querySelector('.hxp'); if (!root) return { missing: true };
  const vis = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const all = [...root.querySelectorAll('*')].filter(vis);
  const out = all.filter(el => { const r = el.getBoundingClientRect(); return r.left < -0.5 || r.right > vw + 0.5; }).map(el => el.className || el.tagName);
  const controls = [...root.querySelectorAll('button, a[href], [role=button]')].filter(vis);
  const small = controls.map(el => { const r = el.getBoundingClientRect(); return [el.className || el.tagName, Math.round(r.width), Math.round(r.height)]; }).filter(([, w, h]) => w < 44 || h < 44);
  const boxes = controls.map(el => [el.className || el.tagName, el.getBoundingClientRect()]), overlap = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i][1], b = boxes[j][1]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap.push([boxes[i][0], boxes[j][0]]); }
  const cut = [...root.querySelectorAll('h1, h2, h3, p, b, small, li, .pg-name, .pg-when, .pg-meta span, .pg-st, button, a')].filter(vis).filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline').map(el => el.className || el.tagName);
  const order = [...root.querySelectorAll('.pg-hero, [aria-label="What needs you"], #pg-h-w, #pg-h-m, #pg-h-u')].map(el => el.id || el.getAttribute('aria-label') || el.className);
  return { vw, wide: document.documentElement.scrollWidth - vw, rootWide: root.scrollWidth - root.clientWidth, out, small, overlap, cut, order, rows: root.querySelectorAll('.pg-row').length, sheet: !!document.getElementById('pg-sheet'), hxp: true };
})()`;

async function session(width, run) {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'phone-home-'));
  const proc = spawn(chrome, ['--headless=new', '--no-startup-window', '--disable-gpu', '--no-sandbox', '--no-first-run', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
    await s('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile: true });
    await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo` });
    await evalIn(`new Promise(r => { const t0 = Date.now(); const k = () => document.querySelector('.pg-row') || Date.now() - t0 > 20000 ? r() : setTimeout(k, 100); k(); })`);
    const touch = async (type, x, y) => s('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const centre = async sel => evalIn(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    const settle = ms => evalIn(`new Promise(r => setTimeout(r, ${ms}))`);
    return await run({ evalIn, touch, centre, settle, shot: async () => (await s('Page.captureScreenshot', { format: 'png' })).result?.data });
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* left to the temp folder */ } }
}

for (const width of [360, 390, 430]) {
  test(`at ${width} px the phone's Home is cut off nowhere, overlaps nothing and scrolls only down`, { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
    await session(width, async ({ evalIn, touch, centre, settle }) => {
      const r = await evalIn(MEASURE);
      assert.ok(!r.missing, 'the phone page is drawn');
      assert.equal(r.vw, width);
      assert.equal(r.wide, 0, 'the page scrolls sideways by 0 px');
      assert.equal(r.rootWide, 0);
      assert.deepEqual(r.out, [], 'no part reaches past the window');
      assert.deepEqual(r.cut, [], 'no text is cut off');
      assert.deepEqual(r.overlap, [], 'no two controls overlap');
      assert.deepEqual(r.small, [], 'every control is 44 px or more both ways');
      assert.equal(r.rows, 6, 'a row for each workstream');
      assert.deepEqual(r.order, ['Can you walk away', 'What needs you', 'pg-h-w', 'pg-h-m', 'pg-h-u'], 'walk away, what needs me, workstreams, machines, units and credit');
      // A real tap opens the sheet; the same checks hold inside it.
      const [x, y] = await centre('.pg-row');
      await touch('touchStart', x, y); await touch('touchEnd', x, y); await settle(500);
      const o = await evalIn(MEASURE);
      assert.ok(o.sheet, 'a tap on a row opens its sheet');
      assert.equal(o.wide, 0); assert.deepEqual(o.out, []); assert.deepEqual(o.cut, []); assert.deepEqual(o.small, []);
      // A real swipe down on its grip closes it.
      const [gx, gy] = await centre('.pg-grab');
      await touch('touchStart', gx, gy); for (let d = 20; d <= 200; d += 20) await touch('touchMove', gx, gy + d); await touch('touchEnd', gx, gy + 200); await settle(400);
      assert.equal(await evalIn(`!!document.getElementById('pg-sheet')`), false, 'a swipe down closes the sheet');
    });
  });
}

test('the sheet closes by Esc and by a tap outside it', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  await session(390, async ({ evalIn, touch, centre, settle }) => {
    const open = async () => { const [x, y] = await centre('.pg-row'); await touch('touchStart', x, y); await touch('touchEnd', x, y); await settle(400); return evalIn(`!!document.getElementById('pg-sheet')`); };
    assert.ok(await open());
    await evalIn(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await settle(300);
    assert.equal(await evalIn(`!!document.getElementById('pg-sheet')`), false, 'Esc closes it');
    assert.ok(await open());
    const [sx, sy] = await centre('.pg-scrim'); await touch('touchStart', sx, 20); await touch('touchEnd', sx, 20); await settle(300);
    assert.equal(await evalIn(`!!document.getElementById('pg-sheet')`), false, 'a tap on the dimmed page closes it');
  });
});

test('the desk Home is drawn from 760 px and up, and the phone page only below it', async () => {
  const { homeHtml } = await import('../web/views/home.js');
  const { demoData } = await import('../web/model/home-data.js');
  const now = Date.UTC(2026, 11, 23, 15), D = demoData(now);
  assert.match(homeHtml(D, { now, width: 759 }), /class="wshome hx hxp/);
  for (const width of [760, 1280]) assert.doesNotMatch(homeHtml(D, { now, width }), /hxp|pg-row/, `at ${width} px the desk page`);
});
