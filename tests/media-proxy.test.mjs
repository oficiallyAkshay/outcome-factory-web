// The server of a media run: it passes the engine's routes through, and holds, delays, drops and hides the stored files on request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startProxy } from '../scripts/media/proxy.mjs';

async function rig(opts = {}) {
  const engine = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(`engine ${req.url}`); });
  await new Promise(r => engine.listen(0, '127.0.0.1', r));
  const web = mkdtempSync(join(tmpdir(), 'media-web-')); writeFileSync(join(web, 'index.html'), '<html><head></head><body>app</body></html>');
  const proxy = await startProxy({ enginePort: () => engine.address().port, token: 'tok', web, hooks: { hi: ({ n }) => ({ n }) }, ...opts });
  const get = path => fetch(proxy.url + path).then(async r => ({ status: r.status, text: await r.text() }), () => ({ status: -1, text: '' }));
  const ctl = (c, q = '') => fetch(`${proxy.url}/api/__proxy/${c}${q}`).then(r => r.json());
  return { proxy, get, ctl, done: () => { proxy.close(); engine.close(); engine.closeAllConnections?.(); } };
}

test('[proxy] it serves the app with the token, passes the engine through and runs a hook', async () => {
  const r = await rig();
  try {
    assert.match((await r.get('/')).text, /<meta name="of-token" content="tok">/);
    assert.equal((await r.get('/api/questions')).text, 'engine /api/questions');
    assert.equal((await r.get('/nope.js')).status, 404);
    assert.deepEqual(await r.ctl('hook/hi', '?n=3'), { n: '3' });
  } finally { r.done(); }
});

test('[proxy] it lists each file asked for after a mark, a missing file is 404, and a delay holds it', async () => {
  const r = await rig();
  try {
    await r.get('/api/blobs/aa'); await r.ctl('mark'); await r.ctl('set', '?missing=bb&delay=300');
    const t = Date.now();
    assert.equal((await r.get('/api/blobs/bb')).status, 404);
    assert.equal((await r.get('/api/blobs/cc')).text, 'engine /api/blobs/cc');
    assert.ok(Date.now() - t >= 280);
    assert.deepEqual((await r.ctl('log')).map(e => [e.hash, e.status]), [['bb', 404], ['cc', 200]]);
  } finally { r.done(); }
});

test('[proxy] a file is held until the click, and the engine away drops the connection', async () => {
  const r = await rig();
  try {
    await r.ctl('set', '?gate=1');
    const held = r.get('/api/blobs/dd');
    await new Promise(ok => setTimeout(ok, 150));
    assert.equal((await r.ctl('log')).at(-1).status, 0);
    await r.ctl('click');
    assert.equal((await held).text, 'engine /api/blobs/dd');
    await r.ctl('set', '?gate=0&away=1');
    assert.equal((await r.get('/api/blobs/ee')).status, -1);
    await r.ctl('set', '?away=0');
    assert.equal((await r.get('/api/blobs/ee')).status, 200);
  } finally { r.done(); }
});

test('[proxy] a load the page gives up is marked aborted', async () => {
  const r = await rig();
  try {
    await r.ctl('set', '?gate=1');
    const c = new AbortController();
    const p = fetch(`${r.proxy.url}/api/blobs/ff`, { signal: c.signal }).catch(() => 'aborted');
    await new Promise(ok => setTimeout(ok, 100)); c.abort(); await p;
    await new Promise(ok => setTimeout(ok, 100));
    assert.equal((await r.ctl('log')).at(-1).aborted, true);
  } finally { r.done(); }
});

test('[proxy] a planted fault changes the page it gives', async () => {
  const r = await rig({ plant: { html: h => h.replace('</head>', '<style>x</style></head>') } });
  try { assert.match((await r.get('/')).text, /<style>x<\/style>/); } finally { r.done(); }
});

test('[proxy] it lists the answers the page sent, with the status the engine gave, and counts the live stream', async () => {
  const r = await rig();
  try {
    await r.get('/api/stream');
    assert.deepEqual(await r.ctl('stream'), { open: 0 });
    await fetch(`${r.proxy.url}/api/tickets/T-1/answer`, { method: 'POST', body: '{}' });
    assert.deepEqual((await r.ctl('answers')).map(a => [a.id, a.status]), [['T-1', 200]]);
  } finally { r.done(); }
});
