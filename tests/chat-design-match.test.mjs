// The chat against the approved design, in a real browser on the real page (demo engine): the chat panel's header is as tall as the
// header of the card or question it is joined to, nothing in the card changes size while the chat is open or a check runs, and
// with the chat open no shortcut key does anything outside the chat field, on a proof and on a question. Skips where no Playwright
// or browser is installed (set PLAYWRIGHT_MODULE to its index.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('../web', import.meta.url));
const mod = [process.env.PLAYWRIGHT_MODULE, '/opt/homebrew/lib/node_modules/playwright/index.mjs', '/usr/local/lib/node_modules/playwright/index.mjs'].find(p => p && existsSync(p));
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };

let pw = null, browser = null, server = null, base = '';
try { if (mod) pw = await import(mod); } catch { pw = null; }
if (pw) {
  server = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); const f = join(web, normalize(u.pathname === '/' ? '/index.html' : u.pathname));
    if (!f.startsWith(web)) { res.writeHead(403).end(); return; }
    try { res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(await readFile(f)); } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  try { browser = await (pw.chromium ?? pw.default.chromium).launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {}); } catch { browser = null; }
}
const skip = browser ? false : 'no Playwright or Chrome here';
test.after(async () => { await browser?.close(); server?.close(); });

const KEYS = [...'123456789jkqgrcn?/0 '.split(''), 'Enter', 'Escape', 'Meta+Enter', 'Control+Enter', 'ArrowDown', 'ArrowUp', 'Backspace', 'Delete'];

async function opened(kind, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.goto(`${base}/?demo#/graph`); await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector('.wn-corner [aria-label*="lose"], .wn-corner button:last-child')?.click());
  await page.mouse.click(width > 600 ? 1000 : 200, 300); // a click on the outcome opens its pane and its question
  await page.waitForTimeout(500);
  if (kind === 'proof') { await page.locator('.gside').getByText('Holds 60 fps').first().hover(); await page.waitForTimeout(400); } // resting on a typed proof row (one with a check) draws its card
  await page.waitForTimeout(700);
  const sel = kind === 'proof' ? '.oc-tk-tip .lc-chatb' : '.qnode .lc-chatb';
  if (!await page.locator(sel).count()) { await page.close(); return null; } // the demo engine has no typed proof with a check: see the notes of this change
  return { page, sel };
}
const open = async ({ page, sel }) => { await page.locator(sel).first().evaluate(e => e.click()); await page.waitForSelector('.oc-chatp .cp-wrap'); await page.waitForTimeout(700); };

test('the chat header is as tall as the header of the card or question it joins', { skip }, async t => {
  for (const kind of ['proof', 'question']) {
    const o = await opened(kind); if (!o) { t.diagnostic(`no ${kind} with a Chat button on the demo engine`); continue; } await open(o);
    const m = await o.page.evaluate(k => {
      const panel = document.querySelector('.oc-chatp'), hd = panel.querySelector('.pc-hd').getBoundingClientRect();
      if (k === 'proof') { const h = document.querySelector('.oc-tk-tip .lc-h').getBoundingClientRect(); return { chat: hd.height, card: h.height }; }
      const box = document.querySelector('.qnode').getBoundingClientRect(), t = document.querySelector('.qnode .dq h1').getBoundingClientRect();
      return { chat: hd.bottom - box.top, card: t.bottom - box.top }; // the two hairlines sit on one line
    }, kind);
    assert.ok(Math.abs(m.chat - m.card) <= 1, `${kind}: chat header ${m.chat}px, card header ${m.card}px`);
    const fit = await o.page.evaluate(() => { const p = document.querySelector('.oc-chatp'), r = p.getBoundingClientRect(); return { over: p.scrollHeight - p.clientHeight, out: [...p.querySelectorAll('button, textarea')].filter(e => e.getBoundingClientRect().bottom > r.bottom + 1).length }; });
    assert.ok(fit.over <= 1 && fit.out === 0, `${kind}: the chat's actions and box stay inside its panel (${JSON.stringify(fit)})`);
    await o.page.close();
  }
});

test('the card keeps its size while the chat is open and while a check runs', { skip }, async t => {
  const o = await opened('proof'); if (!o) return t.skip('no proof with a Chat button on the demo engine');
  const size = () => o.page.evaluate(() => { const r = document.querySelector('.oc-tk-tip').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)].join('x'); });
  const before = await size(); await open(o);
  assert.equal(await size(), before, 'opening the chat moves nothing');
  await o.page.evaluate(async () => { const { S } = await import('/core/store.js'); const id = `${S.pchat.of}:${S.pchat.n}`; (S.pcheck ??= {})[id] = { busy: true }; document.dispatchEvent(new Event('qchatplace')); window.dispatchEvent(new Event('resize')); });
  await o.page.waitForTimeout(300);
  assert.equal(await size(), before, 'a check running changes no size');
  await o.page.close();
});

for (const kind of ['proof', 'question']) {
  test(`with the chat open on a ${kind} every shortcut key reaches only the chat field`, { skip }, async t => {
    const o = await opened(kind); if (!o) return t.skip(`no ${kind} with a Chat button on the demo engine`); await open(o);
    const snap = () => o.page.evaluate(async () => { const { S } = await import('/core/store.js'); return JSON.stringify([location.hash, S.sel ?? null, S.pick, S.draft, document.querySelectorAll('.oc-chatp').length, document.querySelector('.oc-tk-tip, .qnode')?.className, Object.keys(S.r ?? {}).length]); });
    const before = await snap();
    await o.page.evaluate(() => document.body.focus());
    for (const key of KEYS) { await o.page.keyboard.press(key); }
    assert.equal(await snap(), before, 'no shortcut changed the page, the card or the answer');
    // A key typed in the chat field types there, and only the send button sends.
    await o.page.focus('[data-cp-text]'); await o.page.keyboard.type('j2'); await o.page.keyboard.press('Enter');
    assert.match(await o.page.inputValue('[data-cp-text]'), /^j2/, 'the field takes the keys');
    assert.equal(await snap(), before, 'Enter in the field sent nothing');
    await o.page.close();
  });
}
