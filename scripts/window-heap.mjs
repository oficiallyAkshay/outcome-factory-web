#!/usr/bin/env node
// Heap table of the window page in a real headless Chrome over a made-up engine with a 6,400-ticket board: the page is opened, its pages are
// visited, and rows, steps and runs arrive on the live stream. Clock time is moved forward (page.clock) so hours of timers run in minutes.
// Prints one row at open and after each simulated hour: JS heap, DOM nodes, listeners, documents, and the largest holders of a heap snapshot.
// Run: node scripts/window-heap.mjs [hours=8] [jobs=8] [--snapshots] [--hold=#/outcomes/OF-1]   --hold keeps that page open all the time, with no visits, and reads it as it is.
//           Chrome: $CHROME_BIN or Chrome for Testing in ~/.cache/puppeteer.
import { createServer } from 'node:http';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { isMain } from './is-main.mjs';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const HASHES = ['#/', '#/graph', '#/needs', '#/outcomes/OF-1', '#/ticket/OF-5', '#/outcomes/OF-1/activity', '#/setup', '#/learning'];

export function chromePath() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const root = join(homedir(), '.cache/puppeteer/chrome');
  if (!existsSync(root)) return null;
  for (const d of readdirSync(root)) { const p = join(root, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'); if (existsSync(p)) return p; }
  return null;
}

// The made-up engine: the page files, the board reads, and a live stream the caller can push events into.
export async function startEngine(board) {
  const streams = new Set();
  const srv = createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    if (u === '/api/stream') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); res.write(': open\n\n'); streams.add(res); req.on('close', () => streams.delete(res)); return; }
    const m = u.match(/^\/api\/(.*)$/);
    if (m) {
      const off = Number(req.url.match(/offset=(\d+)/)?.[1] ?? 0), name = m[1];
      const body = name === 'tickets' ? board.tickets.slice(off, off + 500) : board.routes[name] ?? (name.startsWith('tickets/') ? board.tickets.find(t => t.id === name.slice(8)) : undefined);
      if (req.method !== 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{}'); }
      res.writeHead(body === undefined ? 404 : 200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(body ?? { error: 'no route' }));
    }
    const p = normalize(join(web, u === '/' ? 'index.html' : u));
    if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const push = (event, data) => { for (const s of streams) s.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  return { url: `http://127.0.0.1:${srv.address().port}`, push, streams: () => streams.size, stop: () => { for (const s of streams) s.end(); srv.closeAllConnections?.(); srv.close(); } };
}

// Top holders of a heap snapshot by constructor name: { name, count, selfMb }.
export function holders(snapshotJson, top = 12) {
  const s = JSON.parse(snapshotJson), f = s.snapshot.meta.node_fields, n = f.length, ti = f.indexOf('type'), ni = f.indexOf('name'), si = f.indexOf('self_size');
  const types = s.snapshot.meta.node_types[0], by = new Map();
  for (let i = 0; i < s.nodes.length; i += n) {
    const t = types[s.nodes[i + ti]], name = t === 'string' || t === 'concatenated string' || t === 'sliced string' ? `(${t})` : t === 'object' || t === 'native' || t === 'closure' || t === 'hidden' ? `${s.strings[s.nodes[i + ni]]}` : `(${t})`;
    const e = by.get(name) ?? { name, count: 0, bytes: 0 }; e.count++; e.bytes += s.nodes[i + si]; by.set(name, e);
  }
  return [...by.values()].sort((a, b) => b.bytes - a.bytes).slice(0, top).map(e => ({ name: e.name.slice(0, 40), count: e.count, mb: +(e.bytes / 1048576).toFixed(2) }));
}

async function main() {
  const hours = Number(process.argv[2] ?? 8), jobs = Number(process.argv[3] ?? 8), snaps = process.argv.includes('--snapshots'), hold = process.argv.find(a => a.startsWith('--hold='))?.slice(7);
  const exe = chromePath(); if (!exe) { console.error('no Chrome for Testing on this machine'); process.exit(2); }
  const { chromium } = await import('playwright');
  const { bigBoard } = await import('../tests/helpers/big-board.mjs');
  const board = bigBoard(), running = board.tickets.filter(t => t.stage === 'running').slice(0, jobs);
  const eng = await startEngine(board);
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.clock.install();
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('crash', () => console.error('PAGE CRASHED'));
  await page.goto(`${eng.url}/${hold ?? '#/'}`);
  await page.waitForSelector('#main *', { timeout: 30000 });
  const read = async (label) => {
    if (!hold) await page.evaluate(() => { location.hash = '#/learning'; }); await page.clock.runFor(3000); // the same resting page at each reading
    await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage');
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
    const row = { at: label, heapMb: +(m.JSHeapUsedSize / 1048576).toFixed(1), nodes: m.Nodes, listeners: m.JSEventListeners, docs: m.Documents, layouts: m.LayoutCount };
    if (snaps) { let buf = ''; const on = ({ chunk }) => { buf += chunk; }; cdp.on('HeapProfiler.addHeapSnapshotChunk', on); await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false }); cdp.off('HeapProfiler.addHeapSnapshotChunk', on); row.top = holders(buf); }
    return row;
  };
  const rows = [await read('open')];
  let sent = 0;
  const hour = async () => {
    for (let step = 0; step < 60; step++) { // one step = one simulated minute: events arrive, the timers run, a page is visited now and then
      for (let i = 0; i < 6; i++, sent++) {
        const t = board.tickets[(sent * 7) % board.tickets.length];
        const row = { ...t, rank: 60 + (sent % 30), updated: Date.now() + sent };
        eng.push('ticket', row); if (i === 0) eng.push('step', { ticket: running[sent % running.length]?.id, step: `check ${sent}` }); eng.push('run', { ticket: t.id });
      }
      await page.clock.runFor(60000);
      if (!hold && step % 6 === 0) { await page.evaluate(h => { location.hash = h; }, HASHES[(step / 6 + sent) % HASHES.length | 0]); await page.clock.runFor(2000); }
    }
  };
  for (let h = 1; h <= hours; h++) { await hour(); rows.push(await read(`${h} h`)); console.error(`[${new Date().toISOString()}]`, JSON.stringify(rows.at(-1))); }
  console.log(JSON.stringify({ jobs, hours, errors: errors.slice(0, 3), rows }, null, 1));
  await browser.close(); eng.stop();
}
if (isMain(import.meta.url)) main().catch(e => { console.error(e); process.exit(1); });
