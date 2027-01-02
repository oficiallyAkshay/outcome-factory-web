// A real page in headless Chrome for the layout tests and the pull request pictures: the app (web/index.html) on the ?demo engine,
// its machine meters given by the test. Not a test file. chrome is null when this machine has no Chrome.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const web = fileURLToPath(new URL('../../web/', import.meta.url));
export const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/local/bin/chromium']
  .find(p => p && existsSync(p)) ?? null;
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
export const GB = 1024 ** 3;
// One machine's reading as the engine sends it; `more` changes it.
export const reading = (more = {}) => ({ at: Date.now(), host: { cores: 10 }, cpu: { busy: 20 }, load: { one: 1.2, five: 1, fifteen: 1 }, memory: { total: 16 * GB, free: 9.4 * GB }, disk: { total: 460 * GB, free: 285 * GB }, ...more });
// A busy engine: many slots on each machine and on Railway, so the footer is as wide as it gets.
export const manyCells = { local: Array(8).fill(null), remote: Array(8).fill(null), burst: {}, burstCells: Array(6).fill({ state: 'up', run: null }), limits: { remote: 8, burst: 6, local: 8, maxCells: 8 }, free: [], waiting: [] };
export const meterBody = (more = {}) => ({ ...reading(), units: { total: 400, left: 152, used: 248, unread: 0, accounts: [], out: [] }, credit: { usd: 42.1, keys: [{ label: '1', usd: 42.1, nextAt: null }], asOf: Date.now() }, ...more });

// Open the graph at `width` x `height` and run fn({ evalIn, shot }). meters: the body of GET /api/meters (null: the route answers nothing, so the
// footer is still reading); cells: the body of GET /api/cells; pane: open the first outcome's side panel first.
export async function withGraph({ width = 1500, height = 900, meters = meterBody({ remote: { name: 'Prod Mac', ...reading({ load: { one: 0.4, five: 0.4, fifteen: 0.4 } }) } }), cells = null, pane = false, route = '#/graph/@games', before = null } = {}, fn) {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]), p = normalize(join(web, u === '/' ? 'index.html' : u));
      if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'graph-chrome-'));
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
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo${route}` });
    const evalIn = async expression => { const r = (await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result; if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'page error'); return r?.result?.value; };
    const nap = ms => new Promise(r => setTimeout(r, ms));
    // Wait until the first outcome card stands still.
    await evalIn(`(async () => { const R = e => e.getBoundingClientRect(); let was = '', same = 0; for (let i = 0; i < 300 && same < 5; i++) { const e = document.querySelector('.gn.outcome'), r = e && R(e), now = r ? [r.left, r.top].join() : ''; same = now && now === was ? same + 1 : 0; was = now; await new Promise(r => setTimeout(r, 100)); } })()`);
    // Give the page its own meters: the engine of the demo has none. null: a read that never answers.
    await evalIn(`(async () => { const api = await import('/core/api.js'), cells = await import('/slot-cells.js'), f = api.currentFetch(), body = ${JSON.stringify(meters)}, cellsBody = ${JSON.stringify(cells)};
      api.missing.delete('meters'); api.useFetch((url, init) => cellsBody && String(url).endsWith('/api/cells') ? Promise.resolve({ ok: true, status: 200, json: async () => cellsBody }) : String(url).includes('/api/meters') ? (body ? Promise.resolve({ ok: true, status: 200, json: async () => body }) : new Promise(() => {})) : f(url, init));
      await Promise.race([cells.readCells(), new Promise(r => setTimeout(r, 1500))]); })()`);
    await evalIn(`document.querySelector('#wn [data-act="wn:close"]')?.click()`); // the What's new card stands in front of the footer
    if (pane) {
      await evalIn(`location.hash = '#/graph/@games/~/OF-45'`);
      await evalIn(`(async () => { for (let i = 0; i < 50 && !document.querySelector('.gside'); i++) await new Promise(r => setTimeout(r, 100)); })()`);
    }
    if (before) await evalIn(before);
    await nap(600);
    const shot = async file => writeFileSync(file, Buffer.from((await s('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
    return await fn({ evalIn, shot, nap });
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the temp folder keeps it */ } }
}
