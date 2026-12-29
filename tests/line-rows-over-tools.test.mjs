// A card's opened lines are never covered by a graph toolbar. At a narrow width the toolbar sits at
// the foot of the canvas (420 px), or over its top (768 px), on a layer above the cards: a card beside it opened its lines under it, so
// the bottom line, and the proof behind it, could not be reached. Drawn in headless Chrome with every style the page loads and the
// page's own hover code (card/hover.js): the bottom line of an open card is laid on the toolbar, and what the window shows at that point
// is read back. Skips with no Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { outcomes } from '../web/model/outcomes.js';
import { cardHtml } from '../web/card/view.js';
import { cardModel } from './helpers/ctx.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));
const css = readFileSync(join(repo, 'web/index.html'), 'utf8').match(/<link rel="stylesheet" href="[^"]+">/g).map(l => l.replace('href="', 'href="/web/')).join('');

// One outcome with four Done-when lines, the last with a typed proof (the live shape of tests/fixtures/proof-check-live.json).
const LIVE = JSON.parse(readFileSync(join(repo, 'tests/fixtures/proof-check-live.json'), 'utf8'));
const BODY = '## Done when\n- Checkout opens in under 2 seconds [checkout]\n- The status page answers [status]\n- The cart loads [cart]\n- Refunds take one step [refunds]\n';
const by = Object.fromEntries(outcomes([{ id: 'G', parent: null, stage: 'ready', title: 'Checkout is fast', updated: 1, body: BODY, lines: LIVE.before.lines }]).map(o => [o.id, o]));
const card = cardHtml(cardModel(by.G, by));

const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${css}</head>
<body><div class="app"><main class="main full" style="height:560px"><div class="graph home" style="height:560px"><div class="gbody">
<div class="gcanvas"><div class="gworld"><div class="gn outcome open ocn" style="left:0;top:0;width:420px">${card}</div></div></div>
<div class="gleft"><div class="gfloat gtools gtitle"><button class="btn">All outcomes</button></div></div>
<div class="gfloat gcam gbar"><button class="btn">Stop sign</button><button class="btn">Find</button><button class="btn">Fit</button><button class="btn">Edit layout</button><div class="gmtrs two" role="group" aria-label="Machine meters"><span class="mtr-g">This Mac CPU 40% Load 9.1 RAM 70% Disk free 20%</span><span class="mtr-g">Units left 300/600</span></div></div>
</div></div></main></div><script type="module">
import { dispatcher } from '/web/core/dispatch.js';
import { attachCards } from '/web/card/hover.js';
dispatcher.install(document); attachCards(() => ({ get: () => undefined }));
const R = e => e.getBoundingClientRect(), gn = document.querySelector('.gn'), bar = document.querySelector('.gbar'), cv = document.querySelector('.gcanvas');
const rows = [...document.querySelectorAll('.oc-row[data-line]')], last = rows.at(-1);
const shows = () => { const r = R(last), b = R(bar), e = document.elementFromPoint(Math.max(r.left, b.left) + 30, r.top + r.height / 2); return e?.closest('.oc-row') === last ? 'the line' : e?.closest('.gfloat') ? 'the toolbar' : String(e?.className); };
// The lines open while the focus is in the card (as while the pointer rests on it): the card's head takes it here. Lay the bottom line's
// middle on the toolbar's middle, then let the focus come to that line.
const head = document.querySelector('.oc-hd'), still = { preventScroll: true }; head.tabIndex = 0; window.focus(); head.focus(still);
const b = R(bar), l = R(last), g = R(gn), c = R(cv);
const mt = R(document.querySelector('.gmtrs'));
const dock = { below: b.top >= c.bottom - 1, metersInBar: mt.top >= b.top - 1 && mt.bottom <= b.bottom + 1, fits: b.left >= 0 && b.right <= innerWidth };
gn.style.left = (b.left + 20 - c.left) + 'px'; gn.style.top = (g.top - c.top + (b.top + b.height / 2) - (l.top + l.height / 2)) + 'px';
last.focus(still);
const r2 = R(last), b2 = R(bar), out = { vw: document.documentElement.clientWidth, lines: rows.length, open: r2.height > 0, onBar: r2.top > b2.top && r2.bottom < b2.bottom, foot: b2.top > innerHeight / 2 };
out.dock = dock; out.lifted = cv.classList.contains('over-tools'); out.shows = shows();
cv.classList.remove('over-tools'); out.without = shows();
gn.style.top = (b2.top > innerHeight / 2 ? 0 : b2.bottom + 40 - c.top) + 'px'; rows[0].focus(still);
out.clear = !cv.classList.contains('over-tools');
rows[0].blur(); out.shut = !cv.classList.contains('over-tools');
// The meters strip hangs out of the tools' box: above it at the foot, below it at the top. Lay the bottom line on the strip.
head.focus(still);
const m = document.querySelector('.gmtrs'), mb = R(m), l3 = R(last), g3 = R(gn), c3 = R(cv);
gn.style.left = (mb.left + 20 - c3.left) + 'px'; gn.style.top = (g3.top - c3.top + (mb.top + mb.height / 2) - (l3.top + l3.height / 2)) + 'px';
last.focus(still);
const r4 = R(last), m4 = R(m), b4 = R(bar), at = document.elementFromPoint(Math.max(r4.left, m4.left) + 30, r4.top + r4.height / 2);
out.meters = { onStrip: r4.top > m4.top && r4.bottom < m4.bottom, outOfBar: m4.bottom <= b4.top + 1 || m4.top >= b4.bottom - 1, lifted: cv.classList.contains('over-tools'), shows: at?.closest('.oc-row') === last ? 'the line' : at?.closest('.gmtrs') ? 'the meters' : String(at?.className) };
parent.document.getElementById('out').textContent = JSON.stringify(out);
</script></body></html>`;

// Headless Chrome keeps a window at least 500 px wide, so the page is drawn in a frame of the width under test.
const outer = width => `<!DOCTYPE html><html><body style="margin:0"><div id="out">pending</div><iframe src="/f.html" style="border:0;width:${width}px;height:800px"></iframe></body></html>`;
const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
const drawn = async width => {
  const s = await new Promise(ok => {
    const srv = createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/t.html' || url === '/f.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(url === '/t.html' ? outer(width) : page); }
      const p = normalize(join(repo, url));
      if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
  const prof = mkdtempSync(join(tmpdir(), 'rows-over-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--window-size=1000,900', '--virtual-time-budget=3000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`],
      { timeout: 60000, maxBuffer: 1 << 24 }, (e, o) => e ? no(e) : ok(o)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 400)}`);
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
};

for (const [width, foot] of [[420, true], [768, false]]) {
  test(`the bottom line of an open card lies over the graph toolbar at ${width} px`, { skip: !chrome && 'no Chrome' }, async () => {
    const r = await drawn(width);
    assert.equal(r.vw, width, `the page is ${width} px wide`);
    assert.equal(r.lines, 4, 'the card has its four lines');
    if (foot) {
      // Narrow: the tools dock under the canvas, which ends above them, and the meters are a row of the docked tools: no card lies under a tool.
      assert.ok(r.dock.below, 'the toolbar docks under the canvas, so no card lies under it');
      assert.ok(r.dock.metersInBar && r.dock.fits, 'the meters row sits inside the docked toolbar, which fits the window');
      return;
    }
    assert.equal(r.foot, foot, 'the toolbar sits at the top');
    assert.ok(r.open && r.onBar, 'the open card\'s bottom line is where the toolbar is');
    assert.equal(r.without, 'the toolbar', 'left on the canvas layer, the toolbar covers the line');
    assert.ok(r.lifted, 'the open lines reach under a toolbar, so the canvas is lifted');
    assert.equal(r.shows, 'the line', 'the window shows the line, not the toolbar');
    assert.ok(r.clear, 'a card whose lines are clear of the toolbars stays under them');
    assert.ok(r.shut, 'and so does the canvas once the lines shut');
    assert.ok(r.meters.onStrip && r.meters.outOfBar, 'the bottom line lies on the meters strip, outside the tools\' box');
    assert.ok(r.meters.lifted, 'lines under the meters strip lift the canvas too');
    assert.equal(r.meters.shows, 'the line', 'the window shows the line, not the meters');
  });
}
