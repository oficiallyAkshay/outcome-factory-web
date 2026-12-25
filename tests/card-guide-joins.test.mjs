// Each guide line of a nested Done-when list joins the marks it links, as the approved mock draws it: a short └ that starts at the
// bottom of the parent's mark, at its centre, and ends touching the left of the child's mark, at every depth; a parent with several
// children shares one vertical that stops at its last child. Drawn by the real card code in headless Chrome with the page's styles,
// for a 3-level chain and a parent with 2 children, with rings and proof fingerprints, one-line and two-line rows. The test skips
// where no Chrome is installed.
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

const LONG = 'A line long enough to wrap onto a second row of the card, so its row is taller than the others and its mark sits lower';
// A card whose lines are [text, parent line numbers, proof state or null]; a proof line draws the fingerprint, any other the ring.
function card(id, recs) {
  const lines = recs.map(([text, parents, proof], i) => ({ line: i + 1, text, state: 'open', parents: parents ?? [],
    ...(proof ? { proof: { target: 'yes' }, typedProof: { proof: { target: 'yes' }, state: proof, lock: { locked: false, waitsFor: 0 }, checkIns: [] } } : {}) }));
  const ts = [{ id, parent: null, stage: 'ready', title: id, updated: 1, body: `Done when\n${recs.map(([t]) => `- ${t}`).join('\n')}\n`, lines }];
  const by = Object.fromEntries(outcomes(ts).map(o => [o.id, o]));
  return cardHtml(cardModel(by[id], by));
}
export const CARDS = {
  chain: card('CHAIN', [['Root', [], 'waiting'], ['Mid', [1], null], ['Leaf', [2], 'waiting']]),
  twins: card('TWINS', [['Parent', [], null], ['First child', [1], 'waiting'], [LONG, [1], null], ['Next', [], null]]),
  mixed: card('MIXED', [['Top', [], 'waiting'], ['Branch', [1], null], ['Deep', [2], 'not met'], ['Deeper', [3], null], ['Side', [1], 'met']]),
};
// A card with wait wires spaces its rows apart (card.css .oc-rows.wired); its guides still join across the gaps.
for (const k of ['chain', 'twins']) CARDS[`${k}Wired`] = CARDS[k].replace('class="oc-rows"', 'class="oc-rows wired"');

// In the page: every row's mark box, and every guide piece as drawn: its vertical (the left border of the <i>) and its elbow (::after).
const probe = `addEventListener('load', () => {
  const res = {};
  for (const c of document.querySelectorAll('[data-k]')) {
    res[c.dataset.k] = [...c.querySelectorAll('.oc-row')].map(r => {
      const m = r.querySelector(':scope > :is(.oc-ring, .oc-met, .oc-fp)').getBoundingClientRect();
      const d = +(r.style.getPropertyValue('--d') || 0);
      const gds = [...r.querySelectorAll(':scope > .gd')].map(g => {
        const b = g.getBoundingClientRect(), a = getComputedStyle(g, '::after');
        const h = a.content !== 'none' && a.display !== 'none' ? { x0: b.left + 1 + parseFloat(a.left), x1: b.left + 1 + parseFloat(a.left) + parseFloat(a.width), y: b.top + parseFloat(a.top) } : null;
        return { cls: g.className, x: b.left, top: b.top, bottom: b.bottom, h };
      });
      return { d, mark: { left: m.left, right: m.right, top: m.top, bottom: m.bottom, cx: (m.left + m.right) / 2, cy: (m.top + m.bottom) / 2 }, gds };
    });
  }
  document.getElementById('out').textContent = JSON.stringify(res);
});`;
const page = `<!DOCTYPE html><html><head><meta charset="utf-8">
${['app', 'cells', 'card'].map(n => `<link rel="stylesheet" href="/web/${n}.css">`).join('')}
<style>body { margin:20px; display:flex; gap:20px; align-items:flex-start } [data-k] { width:300px } [data-k] .oc-rows { display:grid !important } /* rows show as on a running card */</style></head>
<body><div id="out">pending</div>${Object.entries(CARDS).map(([k, h]) => `<div data-k="${k}">${h}</div>`).join('')}<script>${probe}</script></body></html>`;

const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
export const serve = (html = page) => new Promise(ok => {
  const s = createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(html); }
    const p = normalize(join(repo, url));
    if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
  }).listen(0, '127.0.0.1', () => ok(s));
});

const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 0.5, `${what}: ${a} is not ${b}`);
// The vertical pieces at x, as [top, bottom] spans merged where they touch.
const spans = (rows, x) => rows.flatMap(r => r.gds.filter(g => Math.abs(g.x - x) <= 0.5).map(g => [g.top, g.bottom])).sort((a, b) => a[0] - b[0])
  .reduce((out, s) => { const l = out.at(-1); if (l && s[0] <= l[1] + 0.5) l[1] = Math.max(l[1], s[1]); else out.push([...s]); return out; }, []);

test('every guide starts at the bottom of its parent\'s mark, at its centre, and ends touching the left of the child\'s mark', { skip: !chrome && 'no Chrome here' }, async () => {
  const s = await serve(), prof = mkdtempSync(join(tmpdir(), 'card-guide-joins-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--window-size=1400,900', '--virtual-time-budget=3000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`],
      { timeout: 60000, maxBuffer: 1 << 24 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 400)}`);
    const res = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    if (process.env.DUMP) console.log(JSON.stringify(res));
    assert.deepEqual(Object.keys(res), Object.keys(CARDS), 'every card drawn');
    assert.deepEqual(res.chain.map(r => r.d), [0, 1, 2], 'the chain is 3 levels deep');
    assert.deepEqual(res.twins.map(r => r.d), [0, 1, 1, 0], 'the parent has 2 children');
    for (const [k, rows] of Object.entries(res)) {
      rows.forEach((p, i) => {
        const kids = []; for (let j = i + 1; j < rows.length && rows[j].d > p.d; j++) if (rows[j].d === p.d + 1) kids.push(rows[j]);
        if (!kids.length) return assert.ok(!p.gds.some(g => g.cls.includes('dn')), `${k} row ${i}: no child, no line down`);
        const x = p.mark.cx - 0.5, last = kids.at(-1);
        // One vertical down from the bottom of the mark, at its centre, unbroken, that stops at the last child's elbow.
        const v = spans(rows, x);
        assert.equal(v.length, 1, `${k} row ${i}: one unbroken vertical (${JSON.stringify(v)})`);
        near(v[0][0], p.mark.bottom, `${k} row ${i}: the vertical starts at the bottom of the mark`);
        near(v[0][1], last.mark.cy + 0.5, `${k} row ${i}: the vertical stops at its last child`);
        for (const c of kids) {
          const e = c.gds.find(g => g.cls.includes('e') && Math.abs(g.x - x) <= 0.5);
          assert.ok(e?.h, `${k}: a child of row ${i} has its elbow under the parent's mark`);
          near(e.h.x0, x, `${k} row ${i}: the elbow leaves the vertical`);
          near(e.h.x1, c.mark.left, `${k} row ${i}: the elbow ends touching the left of the child's mark`);
          near(e.h.y + 0.5, c.mark.cy, `${k} row ${i}: the elbow meets the child's mark at its middle`);
        }
      });
    }
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
});
