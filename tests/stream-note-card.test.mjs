// The work stream note card, drawn in headless Chrome with every style the page loads (skips with no Chrome): no note and no Add note in the
// ribbon and the same ribbon height with and without a note; the button, and the card in its place, at the top left of the canvas; at 1500,
// 1000 and 390 px, with the side pane open and closed, the card lies over no control; under 761 px it is in the page flow and takes the
// width of the screen. Typing, saving and the pointer are in stream-notes.test.mjs and the page's own pointer code (the card is no part of the canvas).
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
const NOTES = { none: { text: '', edit: null }, short: { text: '# Plan\n\nCheck the keys\nthen the rest', edit: null }, typing: { text: 'x', edit: { text: 'Typing here' } } };
const script = `<script>
const R = e => e.getBoundingClientRect(), box = e => { const r = R(e); return [r.left, r.top, r.right, r.bottom] };
const note = document.querySelector('.ntf'), ribbon = document.querySelector('.gtitle');
const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const n = box(note), controls = [...document.querySelectorAll('button, summary, a[href], input, select, textarea')].filter(e => !note.contains(e) && R(e).width > 0 && R(e).height > 0 && getComputedStyle(e).visibility !== 'hidden');
const out = { ribbonH: R(ribbon).height, inRibbon: !!ribbon.closest('.gleft').querySelector('.nt-add, .nt-card, .sn-add, .snotes'), left: R(note).left - R(document.querySelector('.gbody')).left, top: R(note).top - R(document.querySelector('.gbody')).top,
  w: R(note).width, h: R(note).height, card: note.classList.contains('nt-card'), screenW: document.documentElement.clientWidth, position: getComputedStyle(note).position,
  covers: controls.filter(e => hit(n, box(e))).map(e => e.className || e.tagName) };
parent.document.body.setAttribute('data-out', JSON.stringify(out));
</script>`;
const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' };
const drawn = async (width, notes, pane = false) => {
  const main = `${graphHtml(data, { ws: 'alpha', streamNotes: notes })}${pane ? '<aside class="gside"><button type="button">Close</button></aside>' : ''}`;
  const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${css}</head><body><div class="app"><main class="main full" style="height:700px">${main}</main></div>${script}</body></html>`;
  const s = await new Promise(ok => {
    const srv = createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<!DOCTYPE html><html><body style="margin:0"><iframe src="/f.html" style="border:0;width:${width}px;height:800px"></iframe></body></html>`); }
      if (url === '/f.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
      const p = normalize(join(repo, url));
      if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
  const prof = mkdtempSync(join(tmpdir(), 'note-card-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--window-size=1600,900', '--virtual-time-budget=3000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`], { timeout: 60000, maxBuffer: 1 << 24 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/data-out="([^"]*)"/);
    assert.ok(m, `the page did not draw: ${dom.slice(0, 300)}`);
    return JSON.parse(m[1].replace(/&quot;/g, '"'));
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
};

test('no note and no Add note in the ribbon, and the ribbon is as high with a note as without', { skip: !chrome && 'no Chrome' }, async () => {
  const none = await drawn(1500, NOTES.none), short = await drawn(1500, NOTES.short), typing = await drawn(1500, NOTES.typing);
  for (const r of [none, short, typing]) assert.equal(r.inRibbon, false);
  assert.equal(short.ribbonH, none.ribbonH); assert.equal(typing.ribbonH, none.ribbonH);
});

for (const width of [1500, 1000, 390]) for (const pane of [false, true]) for (const [name, notes] of Object.entries(NOTES)) {
  test(`the ${name} note at ${width} px${pane ? ' with the side pane open' : ''} lies over no control`, { skip: !chrome && 'no Chrome' }, async () => {
    const r = await drawn(width, notes, pane);
    assert.deepEqual(r.covers, []);
    assert.equal(r.card, name !== 'none');
    if (width >= 761) {
      assert.ok(Math.abs(r.left - 16) <= 1.5, `the corner mirrors Edit layout's edge distance: ${r.left}`);
      assert.equal(r.position, 'absolute');
      if (r.card) { assert.equal(r.w, 320); assert.equal(r.h, 160); }
    } else {
      assert.equal(r.position, 'relative', 'in the page flow');
      if (r.card) assert.ok(r.w >= r.screenW - 2 * 16 - 1 && r.w <= r.screenW, `the width of the screen: ${r.w} of ${r.screenW}`);
    }
  });
}
