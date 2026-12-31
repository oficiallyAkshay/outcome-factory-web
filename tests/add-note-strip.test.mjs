// The Add note strip joins the work stream header card: as wide as the card, on its bottom edge, the card's bottom corners square and
// the strip's bottom corners round, so one outline runs down both sides and curves at the foot. Drawn in headless Chrome with every
// style the page loads; focus inside the header shows the strip (as hover does). Skips with no Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { graphHtml } from '../web/views/graph-chrome.js';

const repo = fileURLToPath(new URL('..', import.meta.url));
const chrome = [process.env.CHROME_BIN, process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p));
const css = readFileSync(join(repo, 'web/index.html'), 'utf8').match(/<link rel="stylesheet" href="[^"]+">/g).map(l => l.replace('href="', 'href="/web/')).join('');
const o = { id: 'o1', key: 'P', kind: 'outcome', title: 'Outcome one', asks: 1, live: [] };
const data = { nodes: [o], links: [], columns: [], lanes: true, streams: [{ id: 'alpha', n: 1 }, { id: 'beta', n: 1 }] };
const notes = { items: [{ id: 'stream:1', text: 'A note about the stream' }, { id: 'stream:2', text: 'Another note' }], edit: null };
const html = n => graphHtml(data, { ws: 'alpha', streamNotes: n, msg: 'A fault message' });
const script = `<script>
const R = e => e.getBoundingClientRect(), card = document.querySelector('.gtitle'), add = document.querySelector('.sn-add');
const before = getComputedStyle(add).display;
document.querySelector('summary.wsn').focus();
const c = R(card), a = R(add), cs = getComputedStyle(card), as = getComputedStyle(add), msg = document.querySelector('.gmsg');
const out = { before, after: as.display, cardW: c.width, addW: a.width, gap: a.top - c.bottom, left: a.left - c.left,
  cardBR: cs.borderBottomRightRadius, cardBL: cs.borderBottomLeftRadius, addBR: as.borderBottomRightRadius, addBL: as.borderBottomLeftRadius, cardR: cs.borderTopLeftRadius,
  msgBelow: msg ? R(msg).top >= a.bottom - 1 : true };
document.title = JSON.stringify(out);
</script>`;
const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' };
const drawn = async (width, n) => {
  const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${css}</head><body><div class="app"><main class="main full" style="height:560px">${html(n)}</main></div>${script}</body></html>`;
  const s = await new Promise(ok => {
    const srv = createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<!DOCTYPE html><html><body style="margin:0"><iframe src="/f.html" style="border:0;width:${width}px;height:800px"></iframe><script>addEventListener('message', e => { document.title = e.data })</script></body></html>`); }
      if (url === '/f.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page.replace('document.title = JSON.stringify(out);', 'parent.document.body.setAttribute("data-out", JSON.stringify(out));')); }
      const p = normalize(join(repo, url));
      if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
  const prof = mkdtempSync(join(tmpdir(), 'add-note-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--window-size=1000,900', '--virtual-time-budget=3000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`], { timeout: 60000, maxBuffer: 1 << 24 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/data-out="([^"]*)"/);
    assert.ok(m, `the page did not draw: ${dom.slice(0, 300)}`);
    return JSON.parse(m[1].replace(/&quot;/g, '"'));
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
};

for (const [width, label, n] of [[420, 'narrow, many notes', notes], [1200, 'wide, one note', { items: notes.items.slice(0, 1), edit: null }], [700, 'phone width, no note', { items: [], edit: null }]]) {
  test(`the Add note strip joins the header card (${label})`, { skip: !chrome && 'no Chrome' }, async () => {
    const r = await drawn(width, n);
    assert.equal(r.before, 'none', 'hidden until the header is hovered or focused');
    assert.equal(r.after, 'block', 'shown on focus');
    assert.ok(Math.abs(r.addW - r.cardW) <= 1, `as wide as the card: ${r.addW} vs ${r.cardW}`);
    assert.ok(Math.abs(r.left) <= 1, `flush with the card's left edge: ${r.left}`);
    assert.ok(Math.abs(r.gap) <= 1.5, `touches the card's bottom edge: ${r.gap}`);
    assert.equal(r.cardBR, '0px'); assert.equal(r.cardBL, '0px');
    // The wide ribbon row has no outline of its own, so only a card with an outline (radius) shares its corner with the strip.
    if (r.cardR !== '0px') { assert.equal(r.addBR, r.cardR); assert.equal(r.addBL, r.cardR); }
    assert.ok(r.msgBelow, 'a message under the header hangs below the strip');
  });
}
