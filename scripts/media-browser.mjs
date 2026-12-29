// Runs every media case in Chrome and in WebKit against a real engine: node scripts/media-browser.mjs <engine folder> [out folder]
// The released app's own web folder is served beside an empty board of the engine, with one open question for each shape of media. Each case
// opens the real question page in a new browser context and reads what it draws (scripts/media/checks.js, the same body the Mac app runs).
// MEDIA_ONLY=<case or case.shape> narrows a run. --plant <late|no-placeholder|squeezed> runs the planted fault of that name: the run must go red.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMediaCases } from '../tests/media-cases-list.mjs';
import { startBoard } from './media/board.mjs';
import { startProxy } from './media/proxy.mjs';
import { PLANTS } from './media/plants.mjs';
import { isMain } from './is-main.mjs';

export const BROWSER_PLACES = ['chrome', 'webkit'];
const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const BODY = readFileSync(fileURLToPath(new URL('./media/checks.js', import.meta.url)), 'utf8');
const SIZES = { '1440x900': [1440, 900], '1280x720': [1280, 720], '390x800': [390, 800] };

// The sizes a case runs at: the options case at three, the others at the desktop size.
export const sizesOf = c => (c.case === 'options-in-reach' ? Object.keys(SIZES) : ['1440x900']);
export const phasesOf = c => (c.case === 'second-open' ? ['1', '2'] : ['1']);

const reset = (proxy, plant) => {
  Object.assign(proxy.state, { answers: [], delay: 0, gate: false, clicked: false, away: false, missing: new Set(), log: [] });
  plant?.state?.(proxy.state);
};

// One run of one case in one browser context: the phases are pages of the same context (a restart of the app keeps its file cache).
async function runCase(browser, proxy, c, { plant, shotPath }) {
  let why = '';
  for (const size of sizesOf(c)) {
    reset(proxy, plant);
    const [width, height] = SIZES[size];
    const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
    try {
      for (const phase of phasesOf(c)) {
        const page = await context.newPage();
        await page.goto(`${proxy.url}/`);
        const r = await page.evaluate(async src => new (Object.getPrototypeOf(async function () {}).constructor)(src)(), `const CASE = ${JSON.stringify(c.case)}, SHAPE = ${JSON.stringify(c.shape)}, PHASE = ${JSON.stringify(phase)}, SIZE = ${JSON.stringify(size)};\n${BODY}`);
        if (shotPath) await page.screenshot({ path: shotPath.replace('.png', `${sizesOf(c).length > 1 ? `-${size}` : ''}${phasesOf(c).length > 1 ? `-p${phase}` : ''}.png`) }).catch(() => {});
        await page.close();
        if (r.attempt !== 'pass') { why = r.why; return { attempt: 'fail', why }; }
      }
    } catch (e) { return { attempt: 'fail', why: String(e.message).split('\n')[0] }; } finally { await context.close(); }
  }
  return { attempt: 'pass', why };
}

// Runs every case with a place in `places`; returns [{ key, case, shape, place, attempts, why }]. The board and the server are new for each browser.
export async function runBrowsers(engineDir, { places = BROWSER_PLACES, log = () => {}, only = process.env.MEDIA_ONLY, plant = null, outDir = null } = {}) {
  const playwright = await import('playwright');
  const outcomes = [], planted = plant ? PLANTS[plant] : null;
  if (plant && !planted) throw new Error(`no planted fault ${plant}`);
  if (outDir) mkdirSync(join(outDir, 'pictures'), { recursive: true });
  for (const place of places) {
    const board = await startBoard(engineDir);
    const proxy = await startProxy({ enginePort: () => board.port, token: board.token, web: WEB, hooks: board.hooks, plant: planted });
    try {
      const browser = await playwright[place === 'chrome' ? 'chromium' : 'webkit'].launch({ headless: true, ...(place === 'chrome' && process.env.MEDIA_CHROME ? { executablePath: process.env.MEDIA_CHROME } : {}) });
      try {
        for (const c of buildMediaCases().filter(x => x.place === place)) {
          if (only && ![c.case, c.key].includes(only)) continue;
          const attempts = [], shotPath = outDir ? join(outDir, 'pictures', `${place}-${c.key}.png`) : null;
          let r = await runCase(browser, proxy, c, { plant: planted, shotPath });
          attempts.push(r.attempt);
          if (r.attempt === 'fail') { log(`[${place}] ${c.key}: ${r.why}`); const again = await runCase(browser, proxy, c, { plant: planted, shotPath: null }); attempts.push(again.attempt); } // a second run decides nothing: fail then pass is a fail
          outcomes.push({ key: c.key, case: c.case, shape: c.shape, place, attempts, why: r.why });
        }
      } finally { await browser.close(); }
    } finally { proxy.close(); board.close(); }
  }
  return outcomes;
}

if (isMain(import.meta.url)) {
  const plantAt = process.argv.indexOf('--plant'), plant = plantAt > 0 ? process.argv[plantAt + 1] : null;
  const out = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : null;
  const outcomes = await runBrowsers(process.argv[2], { log: m => console.log(m), plant, outDir: out });
  if (out) writeFileSync(join(out, 'media-browser.json'), JSON.stringify(outcomes, null, 1));
  console.log(`media cases: ${outcomes.filter(o => o.attempts.every(a => a === 'pass')).length} pass of ${outcomes.length}`);
}
