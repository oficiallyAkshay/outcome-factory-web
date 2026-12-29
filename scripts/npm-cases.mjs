// Runs every case of the npm setup card in a real browser: node scripts/npm-cases.mjs <out folder> [case key ...]
// The page and an engine copy with cards.npm on (tests/helpers/npm-sim.mjs) and a local npm registry that asks for approval on a page,
// as npm does. Nothing here touches a live board or a real package. Each case runs in WebKit (the Mac app's engine); the whole setup also
// runs in Chromium, in the graph's question box and at 390 px. The out folder gets report.json, report.md and a picture for each case.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { startSim } from '../tests/helpers/npm-sim.mjs';
import { isMain } from './is-main.mjs';

const card = id => `document.querySelector('.qnpm')?.dataset.npm === '${id}'`;
const steps = `[...document.querySelectorAll('li.qstep')].map(x => x.dataset.step).join()`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// One browser tab on the page: until(expr), press(text), steps().
function pageOf(page, shot) {
  const until = async (expr, what, ms = 15000) => {
    try { await page.waitForFunction(expr, null, { timeout: ms, polling: 100 }); } catch {
      const seen = await page.evaluate(`document.body.innerText.slice(0, 300) + ' | ' + [...document.querySelectorAll('.qadd')].map(b => b.textContent).join()`).catch(() => '?');
      assert.fail(`timed out: ${what} (page: ${String(seen).replace(/\s+/g, ' ')})`);
    }
  };
  const press = async text => { await until(`[...document.querySelectorAll('.qadd, button')].some(x => x.textContent.includes(${JSON.stringify(text)}))`, `the ${text} button`); await page.evaluate(`[...document.querySelectorAll('.qadd, button')].find(x => x.textContent.includes(${JSON.stringify(text)})).click()`); };
  return { page, until, press, shot, steps: () => page.evaluate(steps), card: id => until(card(id), `the card is ${id}`) };
}

// Approve on npm's page, in a second tab.
async function approve(ctx, sim) {
  assert.match(sim.disk.url ?? '', /^https:\/\/127\.0\.0\.1:\d+\/registry\/approve\//, 'the engine gave npm\'s approval page (https)');
  const reg = await ctx.newPage();
  await reg.goto(sim.disk.url);
  await reg.click('#approve');
  await reg.waitForSelector('#done');
  await reg.close();
}

// From any state to done: approve when the card asks, until the card says done.
async function finish(h, ctx, sim) {
  for (let i = 0; i < 6; i++) {
    await h.until(`['approve', 'done'].includes(document.querySelector('.qnpm')?.dataset.npm)`, 'the card asks to approve or says done');
    if (await h.page.evaluate(card('done'))) return;
    await approve(ctx, sim);
    await h.until(`document.querySelector('.qnpm')?.dataset.npm !== 'approve'`, 'the card moves on after the approval');
  }
}
const doneAll = async (h, sim) => { await h.card('done'); assert.equal(await h.steps(), 'done,done,done,done'); assert.deepEqual(sim.registry.pkg.versions, ['0.1.0'], 'the first release is on the local registry'); assert.equal(sim.registry.pkg.trusted, 'sample-org/sample-pkg'); };

const STEP = ['Sign in to npm', 'Check the package name', 'Allow the repository to publish', 'Make the first release'];
const CASES = [];
const add = (key, title, places, run, opts = {}) => CASES.push({ key, title, places, run, ...opts });

add('whole', 'The whole setup, up to the first release on the local registry', ['webkit', 'chromium'], async ({ h, ctx, sim }) => {
  await h.card('ready'); assert.equal(await h.steps(), 'not started,not started,not started,not started');
  await h.press('Set up npm'); await h.card('approve'); await h.shot('approve');
  await approve(ctx, sim); await doneAll(h, sim);
});
add('whole-graph', 'The whole setup in the graph\'s question box', ['chromium'], async ({ h, ctx, sim }) => {
  await h.until(`!!document.querySelector('.oc-badge.you')`, 'the outcome card has its question badge'); await h.page.click('.oc-badge.you');
  await h.until(`!!document.querySelector('.qnode .qnpm')`, 'the question box holds the npm card'); await h.shot('box');
  await h.card('ready'); await h.press('Set up npm'); await h.card('approve'); await approve(ctx, sim); await doneAll(h, sim);
}, { url: 'graphUrl' });
add('whole-390', 'The whole setup at 390 px: the phone is told to use the Mac, then shows the finished card', ['chromium'], async ({ h, ctx, sim, open }) => {
  await h.until(`document.body.innerText.includes('Open this question on the Mac to set up npm.')`, 'a phone is told to open the question on the Mac');
  assert.equal(await h.page.evaluate(`!![...document.querySelectorAll('.qadd')].find(x => x.textContent.includes('Set up npm'))`), false, 'a phone has no Set up npm button');
  await h.shot('phone-told');
  const mac = await open(false); await mac.press('Set up npm'); await mac.card('approve'); await approve(ctx, sim); await mac.card('done');
  await h.until(card('done') + ` && !document.body.innerText.includes('Open this question on the Mac')`, 'the phone shows the finished card');
  assert.equal(await h.page.evaluate('document.documentElement.scrollWidth <= 390'), true, 'nothing is wider than 390 px');
}, { phone: true });

for (const [i, name] of STEP.entries()) {
  add(`fail-${i + 1}`, `${name} fails once, and Try again finishes the setup`, ['webkit'], async ({ h, ctx, sim }) => {
    if (i === 0) sim.registry.signedIn = false; else sim.failOnce(name);
    await h.press('Set up npm'); if (i === 3) { await h.card('approve'); await approve(ctx, sim); } await h.card('failed');
    assert.equal(await h.steps(), STEP.map((_, j) => (j < i ? 'done' : j === i ? 'failed' : 'not started')).join());
    assert.ok(await h.page.evaluate(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Try again'))`), 'the card offers Try again');
    await h.shot('failed'); sim.registry.signedIn = true;
    await h.press('Try again'); await finish(h, ctx, sim); await doneAll(h, sim);
  });
}
add('stop', 'A stopped card keeps Not now and Add note, and Try again still works after them', ['webkit'], async ({ h, ctx, sim }) => {
  sim.failOnce('Check the package name'); await h.press('Set up npm'); await h.card('failed');
  assert.ok(await h.page.evaluate(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Not now'))`), 'Not now is on the stopped card');
  await h.press('Add note'); await h.page.fill('textarea', 'Looking at it.'); await h.press('Add note');
  await h.until(`document.body.innerText.includes('Note sent to the ticket.')`, 'the note is sent'); await h.card('failed');
  await h.press('Try again'); await finish(h, ctx, sim); await doneAll(h, sim);
});
add('not-now', 'Not now shows the plain question, and the quiet row starts the setup again', ['webkit'], async ({ h, ctx, sim, goto }) => {
  await h.card('ready'); await h.press('Not now');
  await h.until(`!document.querySelector('.qnpm') && !!document.querySelector('textarea')`, 'the plain question has its answer field'); await h.shot('plain');
  await h.until(`!!document.querySelector('details.qnn')`, 'the Not now fold is on the page');
  assert.ok(await h.page.evaluate(`document.querySelector('details.qnn').getBoundingClientRect().left >= 16`), 'the Not now fold keeps the page margin');
  await h.page.click('details.qnn > summary'); await h.until(`document.querySelector('details.qnn')?.open`, 'the fold opens'); await h.shot('quiet-row');
  await h.page.click('details.qnn button'); await h.card('ready'); assert.equal(sim.npmCalls, 0, 'the row only brings the card back');
  await h.press('Set up npm'); await h.card('approve'); await approve(ctx, sim); await doneAll(h, sim);
});
add('owned-name', 'A name owned by someone else stops the setup, and Try again finishes it when the name is free', ['webkit'], async ({ h, ctx, sim }) => {
  sim.registry.pkg.owner = 'someone-else'; await h.press('Set up npm'); await h.card('failed');
  assert.ok(await h.page.evaluate(`document.body.innerText.includes('belongs to someone-else')`), 'the card says who owns the name'); assert.equal(await h.steps(), 'done,failed,not started,not started'); await h.shot('owned');
  sim.registry.pkg.owner = 'us'; await h.press('Try again'); await finish(h, ctx, sim); await doneAll(h, sim);
});
add('restart', 'The engine restarts in the middle, the card does not stay empty, and Try again finishes the setup', ['webkit'], async ({ h, ctx, sim }) => {
  await h.press('Set up npm'); await h.card('approve');
  await sim.restart();
  await h.until(`document.querySelector('.qnpm')?.dataset.npm === 'failed'`, 'the card shows the stop after the engine came back', 20000); await h.shot('after-restart');
  await h.press('Try again'); await finish(h, ctx, sim); await doneAll(h, sim);
});
add('note-alone', 'Add note alone sends the note and leaves the setup as it was', ['webkit'], async ({ h, sim }) => {
  await h.card('ready'); await h.press('Add note'); await h.until(`!!document.querySelector('textarea')`, 'the note field opens');
  await h.page.fill('textarea', 'Please do this today.'); await h.press('Add note');
  await h.until(`document.body.innerText.includes('Note sent to the ticket.')`, 'the card says the note was sent'); await h.shot('note');
  assert.deepEqual(sim.notes, ['Please do this today.']); assert.equal(sim.answers.length, 0, 'a note answers nothing'); assert.equal(sim.npmCalls, 0, 'a note starts nothing'); await h.card('ready');
});
add('note-press', 'Add note and then Set up npm: the note stays and the setup finishes', ['webkit'], async ({ h, ctx, sim }) => {
  await h.press('Add note'); await h.page.fill('textarea', 'Go ahead.'); await h.press('Add note'); await h.until(`document.body.innerText.includes('Note sent to the ticket.')`, 'the note is sent');
  await h.press('Set up npm'); await h.card('approve'); await approve(ctx, sim); await doneAll(h, sim);
  assert.deepEqual(sim.notes, ['Go ahead.']); assert.equal(sim.answers.length, 0);
});
add('setting-off', 'With the setting off, the same question can still be answered', ['webkit'], async ({ h, sim }) => {
  await h.until(`!!document.querySelector('textarea')`, 'the plain question has its answer field');
  assert.equal(await h.page.evaluate(`!!document.querySelector('.qnpm')`), false, 'no card with the setting off');
  await h.page.fill('textarea', 'Done by hand.'); await h.shot('plain-question'); await h.press('Send answer');
  const t0 = Date.now(); while (!sim.answers.length && Date.now() - t0 < 8000) await sleep(100);
  assert.equal(sim.answers.length, 1, 'the answer reached the engine');
}, { setting: false });

export { CASES };

export async function run(out, only = []) {
  const { chromium, webkit } = await import('playwright');
  mkdirSync(out, { recursive: true });
  const rows = [];
  for (const place of ['webkit', 'chromium']) {
    const browser = await (place === 'webkit' ? webkit : chromium).launch({ headless: true });
    for (const c of CASES.filter(c => c.places.includes(place) && (!only.length || only.includes(c.key)))) {
      const sim = await startSim({ setting: c.setting ?? true });
      const phone = !!c.phone, ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: phone ? 390 : 1440, height: 900 }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
      const row = { key: c.key, title: c.title, place, result: 'pass', picture: null, error: null };
      const file = `${c.key}-${place}.png`;
      try {
        const open = async (p = phone) => { const pg = p === phone ? await ctx.newPage() : await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } })).newPage(); await pg.goto(c.url ? sim[c.url] : sim.url); return pageOf(pg, name => pg.screenshot({ path: join(out, `${c.key}-${place}-${name}.png`) })); };
        const h = await open();
        const goto = async u => { await h.page.goto(u); await h.page.reload(); };
        await c.run({ h, ctx, sim, open, goto });
        await h.page.screenshot({ path: join(out, file) }); row.picture = file;
      } catch (e) {
        row.result = 'fail'; row.error = String(e.message ?? e).slice(0, 500);
        try { const pg = ctx.pages()[0]; if (pg) { await pg.screenshot({ path: join(out, file) }); row.picture = file; } } catch {}
      } finally { await ctx.close().catch(() => {}); await sim.close(); }
      console.log(`[${new Date().toISOString()}] ${row.result} ${place} ${c.key}${row.error ? `: ${row.error}` : ''}`);
      rows.push(row);
    }
    await browser.close();
  }
  writeFileSync(join(out, 'report.json'), JSON.stringify(rows, null, 2));
  writeFileSync(join(out, 'report.md'), `# npm setup card, every case in a real browser\n\n| Case | Browser | Result | Picture |\n|---|---|---|---|\n${rows.map(r => `| ${r.title} | ${r.place} | ${r.result}${r.error ? `: ${r.error}` : ''} | ${r.picture ?? ''} |`).join('\n')}\n`);
  return rows;
}

if (isMain(import.meta.url)) {
  const rows = await run(process.argv[2] ?? '.proof/npm-cases', process.argv.slice(3));
  process.exit(rows.some(r => r.result !== 'pass') ? 1 : 0);
}
