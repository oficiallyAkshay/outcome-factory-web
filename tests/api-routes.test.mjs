import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scan } from '../scripts/api-routes.mjs';

test('the route scan lists every engine route the page calls, with its method, ids as {id} and no query', () => {
  const dir = mkdtempSync(join(tmpdir(), 'routes-'));
  writeFileSync(join(dir, 'a.js'), [
    "const api = params.get('api');",
    "get(`tickets?limit=500&offset=${off}`); optional(`tickets/${encodeURIComponent(id)}/why`);",
    "post('lanes', req.body, 'PUT'); post(`lessons/${id}`, body);",
    "write('/api/config', { paused }); const r = { method: 'PUT', path: `/api/outcomes/${x}/place`, body };",
    "new EventSource(`${API}/api/stream`);",
  ].join('\n'));
  writeFileSync(join(dir, 'demo.js'), "get('only-in-the-demo');");
  assert.deepEqual(scan(dir).map(r => `${r.method} ${r.path}${r.pending ? ' (pending)' : ''}`), [
    'GET /api/stream', 'GET /api/tickets', 'GET /api/tickets/{id}/why', 'POST /api/config (pending)',
    'POST /api/lessons/{id} (pending)', 'PUT /api/lanes', 'PUT /api/outcomes/{id}/place',
  ]);
});

test('the page asks the engine for its version', () => {
  assert.ok(scan(fileURLToPath(new URL('../web', import.meta.url))).some(r => r.method === 'GET' && r.path === '/api/version'));
});

test('the stop sign route is an engine route now (engine 0.9.0), not marked pending', () => {
  const sign = scan(fileURLToPath(new URL('../web', import.meta.url))).find(r => r.path === '/api/tickets/{id}/sign');
  assert.deepEqual(sign, { method: 'PUT', path: '/api/tickets/{id}/sign' });
});

test('a write that picks PUT or DELETE lists both, so the work stream layout routes reach the engine\'s contract test', () => {
  const routes = scan(fileURLToPath(new URL('../web', import.meta.url))).filter(r => r.path.startsWith('/api/streams/')).map(r => `${r.method} ${r.path}`);
  assert.deepEqual(routes, ['DELETE /api/streams/{id}/layout/{id}/{id}', 'GET /api/streams/{id}/layout', 'PUT /api/streams/{id}/layout/{id}/{id}']);
});

test('a file sent as its own bytes (an answer\'s attachment) is a route the engine\'s contract test sees', () => {
  const routes = scan(fileURLToPath(new URL('../web', import.meta.url)));
  assert.ok(routes.some(r => r.method === 'POST' && r.path === '/api/tickets/{id}/attachments' && !r.pending));
});
