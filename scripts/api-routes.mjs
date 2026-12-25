#!/usr/bin/env node
// Every engine route the page calls, as JSON: { routes: [{ method, path, pending? }] }. The engine vendors this list as
// tests/fixtures/app-routes.json, and its contract test fails when a route here is not in its docs/openapi.json.
// After a change to the page's calls, regenerate it: node scripts/api-routes.mjs > <engine>/tests/fixtures/app-routes.json
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';

// Routes the page calls before the engine has them, each with what brings it. The contract test lets these through.
export const PENDING = {
  'GET /api/lessons': 'the lesson store',
  'POST /api/lessons/{id}': 'the lesson store',
  'GET /api/metrics': 'Done-when line values',
  'GET /api/config': 'pause and slots settings',
  'POST /api/config': 'pause and slots settings',
  'POST /api/integrations/{id}': 'the settings page drops this call',
  'POST /api/outcomes/{id}/chat': 'the chat agent of the Chat tab',
  'POST /api/tickets/{id}/preview': 'the site preview of a question',
  'DELETE /api/tickets/{id}/preview': 'the site preview of a question',
  'GET /api/push': 'the phone alerts of the engine',
  'POST /api/push/subscriptions': 'the phone alerts of the engine',
  'DELETE /api/push/subscriptions': 'the phone alerts of the engine',
  'POST /api/push/test': 'the phone alerts of the engine',
};

// The ways the page names a route: get, optional, postFile, post (PUT or DELETE when the call says so; both for a call that picks one), a setup write, a { method, path }
// request, and the stream. A ${...} part of a path is an id; a query is dropped.
const FORMS = [
  [/(?<![.\w])(?:get|optional)\((['`])(.+?)\1/g, () => 'GET'],
  [/(?<![.\w])(?:post|send|sendSave)\((['`])(.+?)\1([^;\n]*)/g, m => (/'PUT' : 'DELETE'\)/.test(m[3]) ? ['PUT', 'DELETE'] : /,\s*'(PUT|DELETE)'\)/.exec(m[3])?.[1] ?? 'POST')],
  [/(?<![.\w])write\((['`])(.+?)\1/g, () => 'POST'],
  [/(?<![.\w])postFile\((['`])(.+?)\1/g, () => 'POST'], // a file's own bytes (an attachment)
  [/method: '(\w+)', path: (['`])(.+?)\2/g, m => m[1], 3],
  [/EventSource\(`\$\{API\}(\/api\/[^`?]+)`/g, () => 'GET', 1],
];
const pathOf = raw => {
  const p = raw.replace('${API}', '').replace(/\?.*$/, '').replace(/\$\{[^}]*\}/g, '{id}');
  return p.startsWith('/api/') ? p : `/api/${p}`;
};

// The page's own files: web/*.js and the two folders of the page's parts (core and ctl).
const sources = dir => ['', 'core', 'ctl'].flatMap(sub => {
  let names = [];
  try { names = readdirSync(join(dir, sub)); } catch { /* a folder the page does not have */ }
  return names.filter(f => f.endsWith('.js') && f !== 'demo.js').map(f => join(dir, sub, f));
});

export function scan(dir) {
  const seen = new Set();
  for (const file of sources(dir)) {
    const src = readFileSync(file, 'utf8');
    for (const [re, method, at = 2] of FORMS)
      for (const m of src.matchAll(re)) for (const verb of [method(m)].flat()) seen.add(`${verb} ${pathOf(m[at])}`);
  }
  return [...seen].sort().map(k => {
    const [method, path] = k.split(' ');
    return { method, path, ...(PENDING[k] ? { pending: PENDING[k] } : {}) };
  });
}

if (isMain(import.meta.url))
  process.stdout.write(JSON.stringify({ routes: scan(fileURLToPath(new URL('../web', import.meta.url))) }, null, 2) + '\n');
