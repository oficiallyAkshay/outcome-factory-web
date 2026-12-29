// The one server of a media run: the app's web folder (index.html with the engine's token in it), and the engine's routes passed through
// with faults the cases ask for on the stored files (/api/blobs/<hash>): a delay, a hold until a click, the engine away, a file missing.
// The page reaches it as its engine, in the browsers and in the Mac app (engine.json names this port), so one fault works in every place.
// Control routes, under /api/__proxy/: set?delay=&gate=&away=&missing=  mark  click  log  hook/<name>. Nothing else is known to the page.
import { createServer, request } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

export function startProxy({ enginePort, token, web, hooks = {}, plant = null }) {
  const state = { answers: [], streams: 0, delay: 0, gate: false, clicked: false, away: false, missing: new Set(), log: [], open: new Set() };
  const waiters = new Set();
  const release = () => { state.clicked = true; for (const w of waiters) w(); waiters.clear(); };
  const json = (res, v) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
  const page = () => readFileSync(join(web, 'index.html'), 'utf8').replace('<head>', `<head><meta name="of-token" content="${token}">`);

  async function control(url, res) {
    const cmd = url.pathname.slice('/api/__proxy/'.length), q = url.searchParams;
    if (cmd === 'set') {
      if (q.has('delay')) state.delay = Number(q.get('delay')) || 0;
      if (q.has('gate')) { state.gate = q.get('gate') === '1'; if (state.gate) state.clicked = false; else release(); }
      if (q.has('away')) { state.away = q.get('away') === '1'; if (state.away) for (const c of state.open) c.destroy(); }
      if (q.has('missing')) state.missing = new Set(q.get('missing').split(',').filter(Boolean));
      return json(res, { ok: true });
    }
    if (cmd === 'mark') { state.log = []; return json(res, { at: Date.now() }); }
    if (cmd === 'click') { release(); return json(res, { at: Date.now() }); }
    if (cmd === 'log') return json(res, state.log);
    if (cmd === 'answers') return json(res, state.answers);
    if (cmd === 'stream') return json(res, { open: state.streams });
    if (cmd.startsWith('hook/') && hooks[cmd.slice(5)]) return json(res, await hooks[cmd.slice(5)](Object.fromEntries(q)));
    res.writeHead(404); res.end('no such control');
  }

  function blob(req, res, url) {
    const hash = decodeURIComponent(url.pathname.split('/').pop()), entry = { hash, at: Date.now(), status: 0, aborted: false };
    state.log.push(entry);
    const forward = () => {
      const up = request({ host: '127.0.0.1', port: enginePort(), path: req.url, method: req.method, headers: req.headers }, r => { entry.status = r.statusCode; res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      up.on('error', () => { try { res.destroy(); } catch {} });
      res.on('close', () => { if (!res.writableEnded) { entry.aborted = true; up.destroy(); } });
      req.pipe(up);
    };
    state.open.add(req.socket);
    res.on('close', () => state.open.delete(req.socket));
    if (state.away) { entry.status = -1; return req.socket.destroy(); }
    if (state.missing.has(hash)) { entry.status = 404; res.writeHead(404); return res.end('no blob'); }
    const go = () => (state.delay ? setTimeout(() => (res.destroyed ? null : forward()), state.delay) : forward());
    if (state.gate && !state.clicked) {
      const w = () => go();
      waiters.add(w);
      res.on('close', () => { if (!res.writableEnded) { entry.aborted = true; waiters.delete(w); } });
      return;
    }
    go();
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/__proxy/')) return control(url, res).catch(e => { res.writeHead(500); res.end(String(e.message)); });
    if (url.pathname.startsWith('/api/blobs/')) return blob(req, res, url);
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/stream') { state.streams++; res.on('close', () => { state.streams--; }); } // the page's live stream: a question made before it opens is not announced to the page
      const sent = req.method === 'POST' && /^\/api\/tickets\/([^/]+)\/answer$/.exec(url.pathname); // an answer the page sent: the engine records the event, its agent writes the answer later
      const up = request({ host: '127.0.0.1', port: enginePort(), path: req.url, method: req.method, headers: req.headers }, r => { if (sent) state.answers.push({ id: decodeURIComponent(sent[1]), at: Date.now(), status: r.statusCode }); res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      up.on('error', e => { res.writeHead(502); res.end(String(e.message)); });
      res.on('close', () => up.destroy());
      return req.pipe(up);
    }
    if (!web) { res.writeHead(404); return res.end('no web folder'); }
    if (url.pathname === '/' || url.pathname === '/index.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(plant ? plant.html(page()) : page()); }
    const file = join(web, decodeURIComponent(url.pathname));
    if (!file.startsWith(web) || !existsSync(file) || file === web) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }); res.end(readFileSync(file));
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ server, state, port: server.address().port, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections?.(); } })));
}
