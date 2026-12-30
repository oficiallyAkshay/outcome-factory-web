// At 390 px an open outcome's pane takes the full width and the graph's tool bar hides (stage 1), and the graph opens with a card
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
  const t = document.querySelector('.tb-title'), tr = t.getBoundingClientRect();
  const c = [...document.querySelectorAll('.gn.outcome')].map(e => e.getBoundingClientRect()).sort((x, y) => x.top - y.top)[0];
  const ct = c && document.querySelector('.gn.outcome .ocn-t, .gn.outcome .t, .gn.outcome')?.getBoundingClientRect();
  const tte = [...document.querySelectorAll('.gn.outcome')].sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top)[0]?.querySelector('.oc-tt'), rg = tte && document.createRange(); rg?.selectNodeContents(tte); const tt = rg?.getBoundingClientRect();
  const kids = [...document.querySelectorAll('#bar > *')].filter(e => e.getBoundingClientRect().width > 0 && !e.hidden), last = kids[kids.length - 1]?.getBoundingClientRect();
  return { barW: kids.map(e => e.id + ':' + Math.round(e.getBoundingClientRect().left) + '-' + Math.round(e.getBoundingClientRect().right)).join(' '), barRight: last ? Math.round(last.right) : 0, barLeftOf: kids.every(e => e.getBoundingClientRect().left >= 0), titleBox: tt ? [Math.round(tt.left), Math.round(tt.right), Math.round(tt.height)] : null, vw: document.documentElement.clientWidth, name: t.textContent, nameW: Math.round(tr.width), nameFull: t.scrollWidth, nameRight: Math.round(tr.right),
    first: c ? [Math.round(c.left), Math.round(c.right)] : null, titleH: Math.round(ct?.height ?? 0), titleLeft: Math.round(ct?.left ?? -1), wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
})()`;

async function read(hash) {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'phone-390-'));
  const proc = spawn(chrome, [...(process.env.CHROME_NO_SANDBOX ? ['--no-sandbox'] : []), '--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
    await s('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo${hash}` });
    await evalIn(`new Promise(r => { const t0 = Date.now(); const open = ${JSON.stringify(hash.includes('/~/'))}; let still = 0; const k = () => { const g = document.querySelector('.gside'); still = g && !g.getAnimations().length ? still + 1 : 0; document.querySelectorAll('.gn.outcome').length && (!open || still >= 5) && Date.now() - t0 > 1500 || Date.now() - t0 > 20000 ? r() : setTimeout(k, 100); }; k(); })`);
    return await evalIn(READ);
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the profile is left to the temp folder */ } }
}


test('at 390 px Home shows the whole name in the top bar', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  const r = await read('#/');
  assert.equal(r.name, 'Outcome Factory');
  assert.ok(r.nameW >= r.nameFull, `the name is not cut (${r.nameW} of ${r.nameFull} px)`);
  assert.ok(r.nameRight <= r.vw, 'the name is inside the screen');
  assert.ok(r.barRight <= r.vw, `the control at the right of the top bar is inside the screen (${r.barRight} of ${r.vw}: ${r.barW})`);
});

test('at 390 px Graph shows the name and opens with its first card whole inside the screen', { skip: !chrome && 'no Chrome here', timeout: 120000 }, async () => {
  const r = await read('#/graph/@games');
  assert.ok(r.nameW >= r.nameFull && r.nameW > 0, `the name shows on Graph (${r.nameW} of ${r.nameFull} px)`);
  assert.ok(r.first, 'the graph draws its cards');
  assert.ok(r.first[0] >= 0 && r.first[0] < r.vw / 2, `the first card starts inside the screen (${r.first}), so its title is not cut at the left edge`);
  assert.ok(r.titleBox && r.titleBox[0] >= 0 && r.titleBox[1] <= r.vw + 1, `the first card's title is whole inside the screen (${r.titleBox})`);
  assert.ok(r.barRight <= r.vw, `the control at the right of the top bar is inside the screen (${r.barRight} of ${r.vw}: ${r.barW})`);
});
