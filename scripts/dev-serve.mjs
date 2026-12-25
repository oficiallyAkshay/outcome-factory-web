#!/usr/bin/env node
// Serves web/ on http://127.0.0.1:7499 and forwards /api/ to the running engine, with its token, so the page in a
// browser reads and writes the real engine (and so Linear) while edits show at once: the page reloads itself when a file in web/ changes.
//
//   node scripts/dev-serve.mjs [port]
//
// The engine is the one ~/.outcome-factory/engine.json names; the token is read again on each call, since an engine
// restart makes a new one. The Origin header is dropped, so the engine takes the call as a same-machine tool.
import { createServer, request } from 'node:http';
import { readFileSync, statSync, watch } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('..', import.meta.url)), 'web');
const port = Number(process.argv[2] ?? 7499);
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const claim = () => { try { return JSON.parse(readFileSync(join(homedir(), '.outcome-factory/engine.json'), 'utf8')); } catch { return null; } };

// Reload on change: an open page listens on /__reload. It also reloads when this server comes back after a stop.
const pages = new Set(); let soon = null;
watch(root, { recursive: true }, () => { clearTimeout(soon); soon = setTimeout(() => { for (const p of pages) p.write('data: change\n\n'); }, 200); });
const LISTEN = "<script>{ let lost = false; const s = new EventSource('/__reload'); s.onmessage = () => location.reload(); s.onerror = () => { lost = true; }; s.onopen = () => { if (lost) location.reload(); }; }</script>";

createServer((req, res) => {
  if (req.url === '/__reload') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write('retry: 1000\n\n');
    pages.add(res); return void req.on('close', () => pages.delete(res));
  }
  // Only this page may call the engine through here: another site open in the same browser is refused.
  const own = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (!own.includes(req.headers.host) || (req.headers.origin && !own.some(h => req.headers.origin === `http://${h}`))) { res.writeHead(403); return res.end(); }
  if (req.url.startsWith('/api/')) {
    const c = claim();
    if (!c?.port) { res.writeHead(502, { 'content-type': 'application/json' }); return res.end('{"error":"no engine.json"}'); }
    const headers = { ...req.headers, host: `127.0.0.1:${c.port}` };
    delete headers.origin; delete headers.referer;
    if (c.token) headers.authorization = `Bearer ${c.token}`;
    const up = request({ host: '127.0.0.1', port: c.port, path: req.url, method: req.method, headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', e => { res.writeHead(502, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); });
    return req.pipe(up);
  }
  const path = decodeURIComponent(req.url.split('?')[0]);
  const file = normalize(join(root, path === '/' ? 'index.html' : path));
  if (!file.startsWith(root + '/')) { res.writeHead(403); return res.end(); }
  try {
    if (!statSync(file).isFile()) throw new Error();
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(file === join(root, 'index.html') ? readFileSync(file, 'utf8').replace('</body>', () => `${LISTEN}\n</body>`) : readFileSync(file));
  } catch { res.writeHead(404); res.end(); }
}).listen(port, '127.0.0.1', () => console.log(`page: http://127.0.0.1:${port}/  (engine: ${claim()?.url ?? 'none'})`));
