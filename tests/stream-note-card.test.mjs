// The work stream note card in the real app (web/index.html on the ?demo engine) in headless Chrome; skips with no Chrome. Checked: no note
// and no Add note in the ribbon and the same ribbon height with and without a note; the button at the top left of the canvas, the card in its
// place, the button back when the text is cleared; Cmd+Enter and Esc; a refused save keeps the text with its reason; a scroll, drag and click on
// the card leave the graph's place, zoom and selection alone; Cmd+Z on the graph leaves the note alone; Fit leaves no card under the note; at
// 1500, 1000 and 390 px, with the side pane open and closed, the card lies over no control and not over Edit layout. Typing, joining and
// limits are in stream-notes.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const chrome = [process.env.CHROME_BIN, process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/local/bin/chromium'].find(p => p && existsSync(p));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const nap = ms => new Promise(r => setTimeout(r, ms));
const R = 'const R = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }, hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];';

// Runs fn(page) in a fresh Chrome window of width x height on the graph of the demo work stream (an outcome's id in `hash` opens the side pane).
async function browse(width, height, hash, fn) {
  const srv = await new Promise(ok => { const s = createServer((req, res) => {
    const p = normalize(join(web, req.url.split('?')[0])); if (!p.startsWith(web) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
  }).listen(0, '127.0.0.1', () => ok(s)); });
  const prof = mkdtempSync(join(tmpdir(), 'note-card-'));
  const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const wsUrl = await new Promise((ok, no) => { let b = ''; proc.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', () => no(new Error('Chrome ended'))); setTimeout(() => no(new Error('no debugging address')), 30000); });
    const sock = new WebSocket(wsUrl); await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
    let n = 0; const wait = new Map(); sock.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id); };
    const send = (method, params = {}, sessionId) => new Promise(r => { const id = ++n; wait.set(id, r); sock.send(JSON.stringify({ id, method, params, sessionId })); });
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html?demo${hash}` });
    const ev = async e => { const r = await s('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'page error'); return r.result?.result?.value; };
    // The page draws late on a slow machine: wait for the graph's first card and for the note control.
    for (let i = 0; i < 200 && !(await ev('!!document.querySelector(".ntf") && !!document.querySelector(".gn")')); i++) await nap(100);
    await ev('document.querySelector(".wn-cw")?.remove()');
    const key = async (k, mods = 0) => { const code = { Enter: 13, Escape: 27 }[k] ?? k.toUpperCase().charCodeAt(0); await s('Input.dispatchKeyEvent', { type: 'keyDown', key: k, modifiers: mods, windowsVirtualKeyCode: code }); await s('Input.dispatchKeyEvent', { type: 'keyUp', key: k, modifiers: mods, windowsVirtualKeyCode: code }); await nap(400); };
    const mouse = (type, x, y, extra = {}) => s('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
    const typeText = async text => { await s('Input.insertText', { text }); await nap(200); };
    const addNote = async text => { await ev('document.querySelector(".nt-add").click()'); await nap(400); await typeText(text); await key('Enter', 4); await nap(800); };
    return await fn({ ev, key, mouse, typeText, addNote, s });
  } finally { proc.kill(); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* left to the temp folder */ } }
}
const opts = { skip: !chrome && 'no Chrome here', timeout: 120000 };

test('no note and no Add note in the ribbon, and the same ribbon height with and without a note', opts, () => browse(1500, 800, '#/graph/@games', async ({ ev, addNote }) => {
  const look = () => ev(`(() => { const l = document.querySelector('.gleft'); return JSON.stringify({ h: l.getBoundingClientRect().height, note: !!l.querySelector('.nt-add, .nt-card, .sn-add, .snotes, .sn-in'), text: /Add note/.test(l.textContent) }); })()`).then(JSON.parse);
  const none = await look();
  assert.deepEqual([none.note, none.text], [false, false]);
  await ev('document.querySelector(".gtitle").dispatchEvent(new MouseEvent("mouseover", { bubbles: true }))');
  assert.deepEqual(await look(), none, 'the same under the pointer');
  await addNote('A note about this stream');
  const some = await look();
  assert.deepEqual([some.note, some.text], [false, false]);
  assert.equal(some.h, none.h, 'the ribbon is as high with a note');
}));

test('a note is added from the button at the top left, the card stands there with no button, and cleared text brings the button back', opts, () => browse(1500, 800, '#/graph/@games', async ({ ev, key, typeText, addNote }) => {
  const at = () => ev(`(() => { ${R} const n = document.querySelector('.ntf'), c = document.querySelector('.gcanvas'), e = document.querySelector('.garr-m'); return JSON.stringify({ add: !!document.querySelector('.nt-add'), card: !!document.querySelector('.nt-card'), read: !!document.querySelector('.nt-read'), left: R(n)[0], edit: R(e), name: document.querySelector('.nt-add')?.getAttribute('aria-label'), tip: document.querySelector('.nt-add')?.title, w: n.getBoundingClientRect().width, h: n.getBoundingClientRect().height }); })()`).then(JSON.parse);
  const b = await at();
  assert.deepEqual([b.add, b.card, b.name, b.tip], [true, false, 'Add note', 'Add note']);
  assert.ok(b.left > 0 && b.left < 40, `at the top left: ${b.left}`);
  assert.ok(Math.abs((b.edit[1]) - 105) < 12, 'level with Edit layout');
  await addNote('# Plan\nCheck the keys');
  const c = await at();
  assert.deepEqual([c.add, c.card, c.read], [false, true, true]);
  assert.equal(c.left, b.left, 'the same corner'); assert.equal(c.w, 320); assert.equal(c.h, 160);
  // Click the note: its raw text opens in the same card at the same size, Esc drops a change, Cmd+Enter with empty text clears it.
  await ev('document.querySelector(".nt-read").click()'); await nap(300);
  assert.equal(await ev('document.querySelector(".sn-in").value'), '# Plan\nCheck the keys');
  await typeText(' and more'); await key('Escape');
  assert.match(await ev('document.querySelector(".nt-read").textContent'), /Check the keys$/, 'Esc dropped the change');
  await ev('document.querySelector(".nt-read").click()'); await nap(300);
  await ev('(() => { const t = document.querySelector(".sn-in"); t.value = ""; t.dispatchEvent(new Event("input", { bubbles: true })); })()'); await key('Enter', 4); await nap(800);
  const d = await at();
  assert.deepEqual([d.add, d.card], [true, false], 'the button is back');
}));

test('a refused save keeps the typed text open with the reason in the card', opts, () => browse(1500, 800, '#/graph/@games', async ({ ev, key, typeText }) => {
  await ev('document.querySelector(".nt-add").click()'); await nap(300);
  await typeText('x'.repeat(4001)); await key('Enter', 4); await nap(600);
  const r = JSON.parse(await ev(`JSON.stringify({ len: document.querySelector('.sn-in')?.value.length, err: document.querySelector('.sn-err')?.textContent, left: document.querySelector('[data-left]')?.textContent })`));
  assert.equal(r.len, 4001, 'the text is still there, nothing cut');
  assert.match(r.err, /1 characters over/); assert.equal(r.left, '1 over');
}));

test('a scroll, a drag and a click on the card leave the graph\'s place, zoom and selection alone; Cmd+Z on the graph leaves the note alone', opts, () => browse(1500, 800, '#/graph/@games', async ({ ev, key, mouse, addNote, s }) => {
  await addNote('# Plan\n' + Array.from({ length: 12 }, (_, i) => `- line ${i}`).join('\n'));
  const state = () => ev(`JSON.stringify({ t: document.querySelector('.gworld')?.style.transform, sel: document.querySelectorAll('.gn.lit, .gn.sel, .gn.on').length, hash: location.hash })`);
  const was = await state();
  const [x, y] = JSON.parse(await ev(`(() => { const r = document.querySelector('.nt-read').getBoundingClientRect(); return JSON.stringify([r.left + 60, r.top + 40]); })()`));
  await s('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: 600 }); await nap(300);
  assert.ok(await ev('document.querySelector(".nt-read").scrollTop') > 0, 'the note scrolls inside the card');
  await mouse('mousePressed', x, y); await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + 150, y: y + 250, button: 'left', buttons: 1 }); await mouse('mouseReleased', x + 150, y + 250); await nap(400);
  assert.equal(await state(), was, 'place, zoom and selection are as they were');
  const text = await ev('document.querySelector(".nt-read").textContent');
  await ev('document.activeElement?.blur()'); await key('Z', 4); await nap(500);
  assert.equal(await ev('document.querySelector(".nt-read")?.textContent'), text, 'Cmd+Z on the graph leaves the note');
}));

test('Fit leaves no card under the note', opts, () => browse(1500, 800, '#/graph/@games', async ({ ev, key, addNote }) => {
  await addNote('A note');
  await ev('document.activeElement?.blur()'); await key('0'); await nap(1500);
  const under = await ev(`(() => { ${R} const n = R(document.querySelector('.ntf')); return [...document.querySelectorAll('.gn')].filter(c => hit(n, R(c))).length; })()`);
  assert.equal(under, 0);
}));

for (const [width, height] of [[1500, 800], [1000, 800], [390, 844]]) for (const pane of [false, true]) for (const withNote of [false, true]) {
  test(`at ${width} px${pane ? ' with the side pane open' : ''} the ${withNote ? 'card' : 'button'} lies over no control`, opts, () => browse(width, height, `#/graph/@games${pane ? '/OF-40' : ''}`, async ({ ev, addNote }) => {
    if (withNote) await addNote('# Plan\nCheck the keys first');
    const r = JSON.parse(await ev(`(() => { ${R} const n = document.querySelector('.ntf'), nb = R(n);
      const controls = [...document.querySelectorAll('button, summary, a[href], input, select, textarea, .garr-m')].filter(e => !n.contains(e) && !e.closest('.gcanvas') && e.checkVisibility({ checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0);
      return JSON.stringify({ covers: controls.filter(e => { const r = R(e), x = Math.min(innerWidth - 1, Math.max(0, (r[0] + r[2]) / 2)), y = Math.min(innerHeight - 1, Math.max(0, (r[1] + r[3]) / 2)); return hit(nb, r) && n.contains(document.elementFromPoint(x, y)); }).map(e => e.className || e.tagName), pane: !!document.querySelector('.gside'), pos: getComputedStyle(n).position, w: n.getBoundingClientRect().width, screen: document.documentElement.clientWidth }); })()`));
    assert.deepEqual(r.covers, []);
    if (pane && width >= 761) assert.equal(r.pane, true, 'the side pane is open');
    if (width < 761) { assert.equal(r.pos, 'relative', 'in the page flow'); if (withNote) assert.ok(r.w >= r.screen - 40, `the width of the screen: ${r.w} of ${r.screen}`); }
    else assert.equal(r.pos, 'absolute');
  }));
}
