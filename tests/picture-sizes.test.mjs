// Question pictures never draw oversized. Drawn by the
// real question views in headless Chrome with the page's styles, at 1440 and 2560 wide, with 1, 2 and 9 pictures (a very wide one,
// a very tall one, a common one and a small one among them), on the Needs page and in the graph's question box: no thumbnail is over
// 420 by 360 (a follow-up's earlier pictures are under 360 high and their two tiles fill the pane width), no page is wider than the window, a small picture keeps its own size, a lone picture is as large as one in a set, and at
// 1440 by 900 the next choice still shows under a choice with one picture. The test skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';

const repo = fileURLToPath(new URL('..', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));

// The pictures, by shape: [width, height]. Served as SVG, so each has its true size.
const SHAPES = { wide: [3000, 300], tall: [300, 3000], common: [1600, 1000], small: [100, 80], c5: [1200, 900], c6: [900, 1200], c7: [2000, 1000], c8: [800, 600], c9: [1400, 1400] };
const svg = ([w, h]) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#8ab"/></svg>`;

const page = `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/web/app.css"><link rel="stylesheet" href="/web/graph.css"></head>
<body style="margin:0"><div id="out">pending</div><div id="root"></div><script type="module">
import { needsHtml, askNodeHtml } from '/web/views/question.js';
const NAMES = ${JSON.stringify(Object.keys(SHAPES))};
const src = n => location.origin + '/pic/' + n + '.svg';
const root = document.getElementById('root'), res = [];
const measure = async (where, n) => {
  for (const img of root.querySelectorAll('img')) img.loading = 'eager';
  await Promise.all([...root.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  for (const img of root.querySelectorAll('img')) {
    const r = img.getBoundingClientRect();
    const tile = img.closest('.qprev') && img.closest('.ofig').getBoundingClientRect(), grid = tile && img.closest('.qprev').getBoundingClientRect();
    res.push({ where, n, name: img.getAttribute('src').replace(/.*\\//, ''), kind: img.closest('.qprev') ? 'qprev' : img.closest('.cmp') ? 'cmp' : img.className || img.parentElement.className, w: r.width, h: r.height, natural: img.naturalWidth,
      ...(tile && { top: Math.round(tile.top), tw: tile.width, th: tile.height, tl: tile.left, tr: tile.right, gl: grid.left, gr: grid.right }) });
  }
  const next = root.querySelectorAll('.op')[1]?.getBoundingClientRect().top ?? null;
  res.push({ where, n, page: document.documentElement.scrollWidth, win: innerWidth, next });
};
for (const n of [1, 2, 9]) {
  const pics = NAMES.slice(0, n);
  const choice = { label: 'With pictures', description: 'The pictures show it.', images: pics.map(p => ({ src: src(p), label: p })) };
  const earlier = { kind: 'question', round: 1, at: '2026-12-18T10:00:00Z', body: { text: 'Earlier?', choices: [{ label: 'Old', images: pics.map(p => ({ src: src('e-' + p), label: p })) }] } };
  const reply = { kind: 'reply', at: '2026-12-18T10:05:00Z', body: { text: 'Yes.', to: 'Why?' } };
  const q = { kind: 'question', round: 2, at: '2026-12-18T10:06:00Z', body: { text: 'Pick one?', choices: [choice, { label: 'Next choice', description: 'Shows on the first screen.' }], images: pics.map(p => ({ src: src('q-' + p), label: p })) } };
  const loose = { kind: 'question', round: 2, at: '2026-12-18T10:06:00Z', body: { text: 'Look?', choices: [{ label: 'Yes' }, { label: 'No' }], attachments: pics.map(p => ({ hash: 'l-' + p, name: p + '.png' })) } };
  const cmp = { kind: 'question', round: 2, body: { text: 'Compare?', choices: [{ label: 'Yes' }, { label: 'No' }], attachments: [{ hash: 'wide', name: 'before.png' }, { hash: 'tall', name: 'after.png' }] } };
  const t = { id: 'X-1', title: 'a ticket' };
  const entries = [earlier, reply, q];
  root.innerHTML = needsHtml([{ t, q, at: 1, outcome: null }], { sel: 'X-1', detail: { 'X-1': { entries } }, allPics: { 'X-1': true } });
  await measure('needs', n);
  root.innerHTML = needsHtml([{ t, q: loose, at: 1, outcome: null }], { sel: 'X-1', detail: { 'X-1': { entries: [loose] } } });
  await measure('needs-loose', n);
  for (const [name, qq, es] of [['box', q, entries], ['box-loose', loose, [loose]], ['box-compare', cmp, [cmp]]]) {
    root.innerHTML = '<div class="qnode">' + askNodeHtml({ t, q: qq }, { entries: es, allPics: true }) + '</div>';
    await measure(name, n);
  }
}
document.getElementById('out').textContent = JSON.stringify(res);
</script></body></html>`;

const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' };
const serve = () => new Promise(ok => {
  const s = createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
    const pic = url.match(/^\/(?:pic|api\/blobs)\/(?:[a-z]-)?(\w+?)(?:\.svg)?$/);
    if (pic && SHAPES[pic[1]]) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(svg(SHAPES[pic[1]])); }
    const p = normalize(join(repo, url));
    if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
  }).listen(0, '127.0.0.1', () => ok(s));
});
const draw = async (w, h) => {
  const s = await serve(), prof = mkdtempSync(join(tmpdir(), 'pic-sizes-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--window-size=${w},${h}`, '--virtual-time-budget=8000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`],
      { timeout: 90000, maxBuffer: 1 << 26 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 400)}`);
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
};

for (const [w, h] of [[1100, 800], [1440, 900], [2560, 1440]]) {
  test(`at ${w} wide no question picture is over 420 by 360 and no page is wider than the window`, { skip: !chrome && 'no Chrome here' }, async () => {
    const res = await draw(w, h);
    const imgs = res.filter(r => r.name), pages = res.filter(r => r.page);
    assert.ok(imgs.length >= 90, `the pictures were drawn (${imgs.length})`);
    for (const r of imgs) {
      assert.ok(r.natural > 0, `${r.where} ${r.n}: ${r.name} loaded`);
      assert.ok((r.kind === 'qprev' || r.w <= 420.5) && r.h <= 360.5, `${r.where}, ${r.n} pictures: ${r.name} (${r.kind}) is ${r.w.toFixed(0)} by ${r.h.toFixed(0)}`);
      if (/small/.test(r.name) && r.kind !== 'qprev') assert.ok(r.w <= 102.5, // 100 px and a 1 px border each side
        `${r.where}: the small picture is not scaled up (${r.w.toFixed(0)} wide)`);
    }
    for (const p of pages) assert.ok(p.page <= p.win, `${p.where}, ${p.n} pictures: the page is ${p.page} wide in a ${p.win} window`);
    // A lone picture is as large as one in a set.
    for (const where of ['needs', 'needs-loose', 'box', 'box-loose']) {
      const size = n => imgs.filter(r => r.where === where && r.n === n && /^(\w-)?wide/.test(r.name)).map(r => Math.round(r.w));
      assert.deepEqual(size(1), size(2), `${where}: one picture alone is the size it has beside another`);
    }
    // A follow-up's earlier pictures sit in equal tiles, as the approved mock-up: in each row every tile and every picture has one size,
    // and each picture fills its tile's width (8 px padding and a 1 px border each side), whatever its own shape.
    const rows = Object.groupBy(imgs.filter(r => r.kind === 'qprev' && r.tw), r => `${r.where} ${r.n} ${r.top}`);
    assert.ok(Object.keys(rows).length >= 4, `the follow-up grids were drawn (${Object.keys(rows).length} rows)`);
    for (const [row, rs] of Object.entries(rows)) {
      const one = (k, what) => assert.equal(new Set(rs.map(r => Math.round(r[k]))).size, 1, `${row}: the ${what} differ (${rs.map(r => `${r.name} ${Math.round(r[k])}`).join(', ')})`);
      one('tw', 'tile widths'); one('th', 'tile heights'); one('w', 'picture widths'); one('h', 'picture heights');
      for (const r of rs) assert.ok(Math.abs(r.tw - 18 - r.w) < 1, `${row}: ${r.name} is ${r.w.toFixed(0)} wide in a ${r.tw.toFixed(0)} tile`);
      // The two tiles of a row fill the pane width, as the mock-up (they once stopped at 438 px each and left the right of a 1060 px pane empty).
      if (rs.length === 2) assert.ok(Math.abs(Math.min(...rs.map(r => r.tl)) - rs[0].gl) < 1 && Math.abs(Math.max(...rs.map(r => r.tr)) - rs[0].gr) < 1,
        `${row}: the tiles span ${Math.round(Math.min(...rs.map(r => r.tl)))} to ${Math.round(Math.max(...rs.map(r => r.tr)))} of a grid ${Math.round(rs[0].gl)} to ${Math.round(rs[0].gr)}`);
    }
    if (w === 1440) {
      const one = pages.find(p => p.where === 'needs' && p.n === 1);
      assert.ok(one.next != null && one.next < h, `at ${w} by ${h} the next choice shows under a choice with one picture (top ${one.next})`);
    }
  });
}
