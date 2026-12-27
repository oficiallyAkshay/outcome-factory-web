// The osv-scanner step of .github/workflows/repo-checks.yml: a security hole already on the base branch never blocks a pull
// request; one the pull request adds does. Reads the JSON reports of the base and of the head and lists each hole only the head holds.
//   node scripts/osv-new.mjs <base report> <head report>     (exit 1 when the head holds a new hole)
import { readFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

export function holes(report) {
  const out = new Set();
  for (const r of report.results ?? []) for (const p of r.packages ?? []) for (const v of p.vulnerabilities ?? [])
    out.add(`${p.package?.ecosystem ?? '?'}:${p.package?.name ?? '?'}@${p.package?.version ?? '?'} ${v.id}`);
  return out;
}

export function newHoles(base, head) {
  const had = holes(base);
  return [...holes(head)].filter(h => !had.has(h)).sort();
}

if (isMain(import.meta.url)) {
  const [base, head] = process.argv.slice(2).map(f => JSON.parse(readFileSync(f, 'utf8')));
  const fresh = newHoles(base, head);
  console.log(`${holes(base).size} holes on the base, ${holes(head).size} on the head, ${fresh.length} new`);
  for (const h of fresh) console.log(`::error::new security hole: ${h}`);
  process.exit(fresh.length ? 1 : 0);
}
