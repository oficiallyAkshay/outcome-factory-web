// Check now in a real browser (Chrome): the engine answers 202 at once and stores the result later (here after 8 s). The card says the
// check runs and Check now is off, keeps its size, shows the reading when it lands with no reload, shows the real reason after a failed
// read (never "engine away"), and still says it runs after a reload, because the engine's press record says so. Skips with no Chrome
// (a missing Chrome fails the test in CI).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const LIVE = JSON.parse(readFileSync(new URL('./fixtures/proof-check-live.json', import.meta.url), 'utf8'));
const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/local/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p));
const skip = !chrome && !process.env.CI && 'no Chrome here';
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const BODY = '## Done when\n- Checkout opens in under 2 seconds [checkout]\n- The status page answers [status]\n';

// An engine with one proof. press() stores the press; the result lands `readMs` later: a reading, or the source's own reason.
function engine({ readMs, fail }) {
  const e = { pressed: null, presses: 0, landedAt: null };
  const line = () => {
    const l = LIVE.before.lines[0], ins = l.typedProof.checkIns, now = Date.now();
    const done = e.pressed != null && now - e.pressed >= readMs;
    if (done && e.landedAt == null) e.landedAt = now;
    const add = done ? [fail ? { kind: 'unread', made: e.landedAt, reason: fail, counts: false } : { kind: 'value', value: 1.9, made: e.landedAt, counts: false, manual: true, source: 'command' }] : [];
    const next = e.pressed != null && !done ? { kind: 'running', manual: true, phase: 'running', at: e.pressed, started: e.pressed } : { kind: 'clock', at: now + 36e5 };
    return [{ ...l, next, typedProof: { ...l.typedProof, checkIns: [...ins, ...add], next } }, ...LIVE.before.lines.slice(1)];
  };
  const row = () => ({ id: 'G', parent: null, stage: 'ready', title: 'Checkout is fast', body: BODY, intent: 'open', updated: 1, lines: line() });
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), json = (o, st = 200) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname.startsWith('/api/')) {
      const p = u.pathname.slice(5);
      if (req.method === 'POST' && p === 'tickets/G/lines/1/check') { e.presses++; e.pressed ??= Date.now(); return json({ read: 'queued', proof: { ...line()[0].typedProof, line: 1, key: 'checkout' } }, 202); }
      if (p === 'tickets') return json([row()]);
      if (p === 'tickets/G') return json(row());
      if (p === 'version') return json({ version: '1.0.0' });
      return ['lanes', 'next', 'runs', 'questions'].includes(p) ? json([]) : p === 'stats' ? json({}) : json({ error: 'no route' }, 404);
    }
    const f = join(WEB, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
    if (!f.startsWith(WEB) || !existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ e, close: () => { server.close(); server.closeAllConnections?.(); }, url: `http://127.0.0.1:${server.address().port}` })));
}

async function open(pg, url) {
  await pg.goto(`${url}/#/outcomes/G`);
  await pg.waitForSelector('.dw-r[data-line="1"]');
  await pg.hover('.dw-r[data-line="1"]');
  await pg.waitForSelector('.oc-lt.lx .lx-chk');
}
const facts = pg => pg.evaluate(() => { const r = s => { const b = document.querySelector(s)?.getBoundingClientRect(); return b && [b.x, b.y, b.width, b.height].map(Math.round).join(); }; const c = document.querySelector('.lx-chk'); return { panel: r('.oc-lt.lx'), btn: r('.lx-chk'), off: c.disabled, label: c.textContent.trim(), text: document.querySelector('.oc-lt.lx').innerText }; });

for (const [name, fail] of [['reading', null], ['real reason', 'the status page answered 503 after 12 s and the proxy in front of it could not reach its upstream service']]) {
  test(`a pressed check on an 8 s read shows running, then the ${name}, with no reload and no "engine away"`, { skip, timeout: 60000 }, async () => {
    const { chromium } = await import('playwright');
    const { e, close, url } = await engine({ readMs: 8000, fail });
    const br = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
    try {
      const pg = await br.newPage({ viewport: { width: 1280, height: 900 } });
      let loads = 0; pg.on('load', () => loads++);
      await open(pg, url);
      const idle = await facts(pg);
      assert.equal(idle.off, false); assert.equal(idle.label, 'Check now');
      await pg.click('.lx-chk');
      await pg.waitForFunction(() => /Check running/.test(document.querySelector('.oc-lt.lx')?.innerText ?? ''));
      const run = await facts(pg);
      assert.equal(run.off, true, 'Check now is off while it runs'); assert.equal(run.label, 'Check now');
      assert.equal(run.panel, idle.panel, 'nothing moves or changes size while it runs'); assert.equal(run.btn, idle.btn);
      await new Promise(r => setTimeout(r, 4000));
      assert.match((await facts(pg)).text, /Check running/, 'still running half way');
      await pg.waitForFunction(() => !/Check running/.test(document.querySelector('.oc-lt.lx')?.innerText ?? ''), null, { timeout: 15000 });
      const done = await facts(pg);
      assert.equal(done.off, false, 'ready again');
      assert.equal(done.panel, idle.panel, 'the card keeps its size when the result lands, reading or reason');
      assert.doesNotMatch(done.text, /engine away|did not answer|Could not check/);
      if (fail) assert.match(done.text, /Could not read the source: the status page answered 503 after 12 s/);
      else assert.ok(await pg.evaluate(() => document.querySelector('.oc-lt.lx [data-pc]')?.dataset.pc.includes('"v":1.9')), 'the new reading is on the chart, marked as one you asked for');
      assert.equal(loads, 1, 'no reload'); assert.equal(e.presses, 1);
    } finally { await br.close(); close(); }
  });
}

test('a page reloaded during a check still sees it running, and then its result', { skip, timeout: 60000 }, async () => {
  const { chromium } = await import('playwright');
  const { e, close, url } = await engine({ readMs: 6000, fail: null });
  const br = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  try {
    const pg = await br.newPage({ viewport: { width: 1280, height: 900 } });
    await open(pg, url);
    await pg.click('.lx-chk');
    await pg.waitForFunction(() => /Check running/.test(document.querySelector('.oc-lt.lx')?.innerText ?? ''));
    await pg.reload(); await open(pg, url);
    await pg.waitForFunction(() => /Check running/.test(document.querySelector('.oc-lt.lx')?.innerText ?? ''));
    assert.equal((await facts(pg)).off, true, 'off after the reload too');
    await pg.waitForFunction(() => document.querySelector('.oc-lt.lx [data-pc]')?.dataset.pc.includes('"v":1.9'), null, { timeout: 15000 });
    assert.equal(e.presses, 1, 'the reload pressed nothing');
  } finally { await br.close(); close(); }
});
