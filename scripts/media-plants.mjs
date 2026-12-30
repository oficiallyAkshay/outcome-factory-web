// Runs each planted fault (scripts/media/plants.mjs) in Chrome on the case it must turn red: node scripts/media-plants.mjs <engine folder> [out folder]
// A plant that leaves every row of its case green means the run cannot see that fault: the script exits 1. It writes media-plants.md,
// the table the pull request shows.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PLANTS } from './media/plants.mjs';
import { runBrowsers } from './media-browser.mjs';
import { verdict } from './chat-results.mjs';
import { isMain } from './is-main.mjs';

export async function runPlants(engineDir, { log = () => {}, outDir = null } = {}) {
  const rows = [];
  for (const [name, plant] of Object.entries(PLANTS)) {
    const out = await runBrowsers(engineDir, { places: ['chrome'], only: plant.case, plant: name, log, outDir: outDir && join(outDir, name) });
    const red = out.filter(o => verdict(o.attempts) === 'fail' && plant.says.test(o.why ?? ''));
    rows.push({ plant: name, case: plant.case, rows: out.length, red: red.length, first: red[0]?.why ?? '' });
  }
  return rows;
}

if (isMain(import.meta.url)) {
  const out = process.argv[3] ?? null;
  if (out) mkdirSync(out, { recursive: true });
  const rows = await runPlants(process.argv[2], { log: m => console.log(m), outDir: out });
  const md = ['| Planted fault | Case | Rows run | Rows red for the planted fault | First red row says |', '| -- | -- | -- | -- | -- |', ...rows.map(r => `| ${r.plant} | ${r.case} | ${r.rows} | ${r.red} | ${r.first || 'nothing: the run stayed green'} |`)].join('\n');
  console.log(md);
  if (out) writeFileSync(join(out, 'media-plants.md'), `${md}\n`);
  process.exitCode = rows.every(r => r.red > 0) ? 0 : 1;
}
