// The whole npm setup, start to end, in a real browser: the page and an engine copy with cards.npm on (tests/helpers/npm-sim.mjs),
// and a local npm registry that asks for approval on a page, as npm does. The test reads the card, presses Set up npm, approves on
// the registry's page in a second tab, and checks the card says done and the registry holds the first release. One step also fails
// once and Try again finishes it. In CI (CI is set) a missing Chrome fails the test; elsewhere it skips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { startSim } from './helpers/npm-sim.mjs';

const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/local/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p));
const skip = !chrome && !process.env.CI && 'no Chrome here';

async function browser() {
  const prof = mkdtempSync(join(tmpdir(), 'npm-setup-'));
  const proc = spawn(chrome, ['--headless=new', '--no-startup-window', '--no-sandbox', '--disable-gpu', '--no-first-run', '--ignore-certificate-errors', `--user-data-dir=${prof}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((ok, no) => { let b = ''; proc.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', () => no(new Error(`Chrome ended: ${b.slice(0, 300)}`))); });
  const sock = new WebSocket(wsUrl);
  await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
  let n = 0; const wait = [];
  sock.onmessage = e => { const m = JSON.parse(e.data), i = wait.findIndex(w => w.id === m.id); if (i >= 0) wait.splice(i, 1)[0].ok(m); };
  const send = (method, params = {}, sessionId) => new Promise(ok => { const id = ++n; wait.push({ id, ok }); sock.send(JSON.stringify({ id, method, params, sessionId })); });
  const tab = async (url, width = 1440, phone = false) => {
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: phone }, sessionId);
    if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 }, sessionId); // a phone: touch, no hover (the card puts the setup away)

    await send('Page.navigate', { url }, sessionId);
    const evalIn = async expr => (r => r.result?.result?.value ?? (r.result?.exceptionDetails ? console.error(JSON.stringify(r.result.exceptionDetails.exception?.description)) : undefined))(await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId));
    // Wait until the expression is truthy (the page changes by itself), else fail with what it last said.
    const until = async (expr, what, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = await evalIn(expr); if (v) return v; if (Date.now() - t0 > ms) assert.fail(`timed out: ${what} (page: ${String(await evalIn('document.body.innerText.slice(0, 300) + " | " + [...document.querySelectorAll(".qadd")].map(b => b.textContent).join()')).replace(/\s+/g, ' ')})`); await new Promise(r => setTimeout(r, 100)); } };
    return { evalIn, until, close: () => send('Target.closeTarget', { targetId }) };
  };
  return { tab, close: async () => { proc.kill(); await new Promise(r => setTimeout(r, 500)); rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } };
}

const cardIs = id => `document.querySelector('.qnpm')?.dataset.npm === '${id}'`;
const press = text => `(() => { const b = [...document.querySelectorAll('.qadd')].find(x => x.textContent.includes('${text.replace(/[^A-Za-z ]/g, '')}')); if (!b) return false; b.click(); return true; })()`;
const stepsOf = `[...document.querySelectorAll('li.qstep')].map(x => x.dataset.step).join()`;

async function approveOn(b, sim) {
  const url = sim.disk.url;
  assert.match(url ?? '', /^https:\/\/127\.0\.0\.1:\d+\/registry\/approve\//, 'the engine gave npm\'s approval page (https)');
  const reg = await b.tab(url);
  await reg.until(`!!document.querySelector('#approve')`, 'npm\'s approval page has its button');
  await reg.evalIn(`document.querySelector('#approve').click()`);
  await reg.until(`!!document.querySelector('#done')`, 'npm says approved');
  await reg.close();
}

test('the whole npm setup runs in a browser: set up, approve on npm\'s page, first release, done', { skip, timeout: 120000 }, async () => {
  const sim = await startSim(), b = await browser();
  try {
    const pg = await b.tab(sim.url);
    await pg.until(cardIs('ready'), 'the card is ready (cards.npm is on)');
    assert.equal(await pg.evalIn(stepsOf), 'not started,not started,not started,not started');
    await pg.until(press('Set up npm'), 'the Set up npm button');
    await pg.until(cardIs('approve'), 'the card asks to approve on npm');
    await approveOn(b, sim);
    await pg.until(cardIs('done'), 'the card says done');
    assert.equal(await pg.evalIn(stepsOf), 'done,done,done,done');
    assert.deepEqual(sim.registry.pkg.versions, ['0.1.0'], 'the first release is on the local registry');
    assert.equal(sim.registry.pkg.trusted, 'sample-org/sample-pkg');
    await pg.close();
  } finally { await b.close(); await sim.close(); }
});

test('a step that fails once shows as failed, and Try again finishes the setup', { skip, timeout: 120000 }, async () => {
  const sim = await startSim(), b = await browser();
  try {
    sim.failOnce('Check the package name');
    const pg = await b.tab(sim.url);
    await pg.until(press('Set up npm'), 'the Set up npm button');
    await pg.until(cardIs('failed'), 'the card shows the stop');
    assert.equal(await pg.evalIn(stepsOf), 'done,failed,not started,not started');
    await pg.until(press('Try again'), 'the Try again button');
    await pg.until(cardIs('approve'), 'the card asks to approve after Try again (it is painted again on every read)');
    await approveOn(b, sim);
    await pg.until(cardIs('done'), 'the card says done');
    assert.deepEqual(sim.registry.pkg.versions, ['0.1.0']);
    await pg.close();
  } finally { await b.close(); await sim.close(); }
});

test('at 390 px a phone is told to use the Mac and then shows the finished card, and with the setting off the same question still takes an answer', { skip, timeout: 120000 }, async () => {
  const sim = await startSim(), b = await browser();
  try {
    const touch = await b.tab(sim.url, 390, true);
    await touch.until(`document.body.innerText.includes('Open this question on the Mac to set up npm.')`, 'a phone is told to open the question on the Mac');
    assert.equal(await touch.evalIn(`!![...document.querySelectorAll('.qadd')].find(x => x.textContent.includes('Set up npm'))`), false, 'a phone has no Set up npm button');
    const pg = await b.tab(sim.url);
    await pg.until(press('Set up npm'), 'the Set up npm button');
    await pg.until(cardIs('approve'), 'the card asks to approve');
    await approveOn(b, sim);
    await pg.until(cardIs('done'), 'the card says done');
    await touch.until(cardIs('done') + ` && !document.body.innerText.includes('Open this question on the Mac')`, 'the phone shows the finished card at 390 px');
    await touch.close(); await pg.close();
  } finally { await b.close(); await sim.close(); }
  const off = await startSim({ setting: false }), b2 = await browser();
  try {
    const pg = await b2.tab(off.url);
    await pg.until(`!!document.querySelector('textarea')`, 'the plain question has its answer field');
    assert.equal(await pg.evalIn(`!!document.querySelector('.qnpm')`), false, 'no card with the setting off');
    await pg.evalIn(`(() => { const t = document.querySelector('textarea'); t.value = 'Done by hand.'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await pg.until(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Send answer')); if (!b) return false; b.click(); return true; })()`, 'Send answer');
    const t0 = Date.now(); while (!off.answers.length && Date.now() - t0 < 8000) await new Promise(r => setTimeout(r, 100));
    assert.equal(off.answers.length, 1, 'the answer reached the engine');
    await pg.close();
  } finally { await b2.close(); await off.close(); }
});
