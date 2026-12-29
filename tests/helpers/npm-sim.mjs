// A copy of the board for the npm setup card, and a local npm registry that asks for approval on a page, as npm does.
// One HTTP server: the page (web/, with cards.npm on or off), the few engine routes the question page reads, the setup the engine runs
// (POST /api/tickets/{id}/npm), and the registry (/registry/...). Nothing here touches a live board or a real package.
// Faults: sim.failOnce(step) makes that step fail once ("Try again" then finishes it); sim.owner = 'someone-else' makes the
// package name belong to another account until it is cleared; sim.restart() ends the engine and starts it again on the same port;
// a setup that was running then reads as failed, so Try again finishes it. Not a test file: the tests import it.
import { createServer } from 'node:http';
import { createServer as createTls } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('../../web/', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
export const STEPS = ['Sign in to npm', 'Check the package name', 'Allow the repository to publish', 'Make the first release'];
export const ID = 'NPM-1';
const PKG = 'sample-pkg', REPO = 'sample-org/sample-pkg';

export async function startSim({ setting = true, stepMs = 120, port = 0 } = {}) {
  const sim = { setting, stepMs, owner: 'us', fail: new Set(), calls: [], notes: [], answers: [], approvals: 0, npmCalls: 0 };
  // The "disk": what survives an engine restart.
  const disk = { steps: STEPS.map(() => 'todo'), state: 'ready', error: null, url: null, approveId: null, round: 1, answered: false };
  const registry = { pkg: { owner: 'us', trusted: null, versions: [] }, approved: new Set(), asked: new Set(), signedIn: true };
  sim.disk = disk; sim.registry = registry;
  let epoch = 0; // a setup loop of an older engine start stops when this moves

  const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const stepsOut = () => STEPS.map((label, i) => ({ id: slug(label), state: disk.steps[i] === 'todo' ? 'waiting' : disk.steps[i], ...(disk.steps[i] === 'failed' && disk.error ? { reason: disk.error } : {}) }));
  const npmBody = () => ({ package: PKG, repo: REPO, workflow: 'release.yml', where: 'the Mac in the hall', state: disk.state,
    ...(disk.url ? { url: disk.url } : {}), ...(disk.state === 'done' ? { run: 'https://github.com/sample-org/sample-pkg/actions/runs/1' } : {}), steps: stepsOut() });
  const question = () => ({ kind: 'question', ticket: ID, round: disk.round, at: 5, source: 'engine', body: { text: `Set up npm for ${PKG}. Run this line: npm trust github ${PKG} --repo ${REPO}`, choices: [], npm: npmBody() } });
  const entries = () => [{ kind: 'note', ticket: ID, round: null, at: 1, source: 'engine', body: { text: 'Created.' } }, question(),
    ...sim.notes.map((text, i) => ({ kind: 'note', ticket: ID, round: null, at: 6 + i, source: 'ui', body: { text } })),
    ...(disk.answered ? [{ kind: 'answer', ticket: ID, round: disk.round, at: 9, source: 'ui', body: { text: sim.answers.at(-1) ?? '' } }] : [])];
  const row = () => ({ id: ID, parent: 'NPM-0', stage: disk.answered ? 'done' : 'waiting', title: 'Set up npm publishing', body: '', intent: 'open', updated: 1, job: 'build', repo: 'sample-pkg', lane: 'main', rank: 50, blockers: [] });
  const outcome = { id: 'NPM-0', parent: null, outcome: null, stage: 'running', title: 'Publish sample-pkg', body: 'Done when\n- [ ] The first release is on npm\n', intent: 'open', updated: 1, job: 'outcome', repo: 'sample-pkg', lane: 'main', rank: 50, blockers: [] };
  const detail = () => ({ ...row(), entries: entries(), runs: [] });

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const set = (i, s) => { disk.steps[i] = s; };
  // The setup, step by step. It resumes at the first step not done, so Try again finishes what a fault stopped.
  async function runSetup() {
    const my = ++epoch, alive = () => my === epoch;
    disk.state = 'running'; disk.error = null; disk.url = null;
    const stop = (i, msg) => { set(i, 'failed'); disk.state = 'failed'; disk.error = msg; };
    for (let i = disk.steps.findIndex(s => s !== 'done'); i < STEPS.length; i++) {
      set(i, 'running'); await sleep(sim.stepMs); if (!alive()) return;
      if (sim.fail.delete(i)) return stop(i, `${STEPS[i]}: npm answered 503 (it is busy).`);
      if (i === 0 && !registry.signedIn) return stop(i, 'npm is not signed in on this Mac.');
      if (i === 1 && registry.pkg.owner !== 'us') return stop(i, `The name ${PKG} belongs to ${registry.pkg.owner}. Pick another name.`);
      if (i === 2) {
        disk.approveId ??= `a${++sim.approvals}`; registry.asked.add(disk.approveId);
        disk.url = `${sim.regOrigin}/registry/approve/${disk.approveId}`;
        while (!registry.approved.has(disk.approveId)) { await sleep(40); if (!alive()) return; }
        registry.pkg.trusted = REPO; disk.url = null; disk.approveId = null;
      }
      if (i === 3) { if (registry.pkg.trusted !== REPO) return stop(i, 'npm does not trust this repository yet.'); if (sim.fail.delete('release')) return stop(i, 'The release workflow failed once.'); registry.pkg.versions.push('0.1.0'); }
      set(i, 'done');
    }
    disk.state = 'done';
  }

  const json = (res, v, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname);
    let body = ''; for await (const c of req) body += c;
    sim.calls.push(`${req.method} ${p}`);
    if (p.startsWith('/api/')) {
      const r = p.slice(5);
      if (req.method === 'GET') {
        if (r === 'tickets') return json(res, [outcome, row()]);
        if (r === 'tickets/NPM-0') return json(res, { ...outcome, entries: [], runs: [] });
        if (r === `tickets/${ID}`) return json(res, detail());
        if (r === 'questions') return disk.answered ? json(res, []) : json(res, [{ ticket: ID, round: disk.round, at: 5, ...question().body }]);
        if (r === 'version') return json(res, { version: '1.0.0' });
        if (['lanes', 'next', 'runs'].includes(r)) return json(res, []);
        if (r === 'cells') return json(res, { local: [null], remote: [null], burst: null, burstCells: [], limits: { remote: 1, burst: 0, maxCells: 1 }, free: [], waiting: [] });
        if (r === 'stats') return json(res, {});
        return json(res, { error: 'no route' }, 404);
      }
      const b = body ? JSON.parse(body) : {};
      if (r === `tickets/${ID}/npm`) { sim.npmCalls++; if (disk.state !== 'running') runSetup(); return json(res, { ok: true }); }
      if (r === `tickets/${ID}/notes`) { sim.notes.push(String(b.text)); return json(res, { ok: true }); }
      if (r === `tickets/${ID}/answer`) { sim.answers.push(String(b.text ?? b.answer ?? JSON.stringify(b))); disk.answered = true; return json(res, { ok: true }); }
      return json(res, { error: 'no route' }, 404);
    }
    if (p.startsWith('/registry/approve/')) {
      const id = p.split('/').pop();
      if (req.method === 'POST') { if (registry.asked.has(id)) registry.approved.add(id); res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><title>npm</title><h1 id="done">Approved. You can close this page.</h1>'); }
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(`<!doctype html><title>npm: approve</title><h1>npm asks for your approval</h1><p>Allow ${REPO} to publish ${PKG}.</p><form method="post"><button id="approve">Approve</button></form>`);
    }
    if (p === '/settings.json') return json(res, { 'cards.npm': sim.setting, 'cards.commands': true });
    const f = normalize(join(web, p === '/' ? 'index.html' : p));
    if (!f.startsWith(web) || !existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
  };

  // npm's approval page is https (the card opens only https addresses): the registry listens over TLS with a certificate made now, for this run.
  const dir = mkdtempSync(join(tmpdir(), 'npm-sim-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-subj', '/CN=127.0.0.1', '-days', '1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
  const tls = createTls({ key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) }, (q, s) => handler(q, s).catch(e => { s.writeHead(500); s.end(String(e)); }));
  rmSync(dir, { recursive: true, force: true });
  await new Promise(ok => tls.listen(0, '127.0.0.1', ok));
  sim.regOrigin = `https://127.0.0.1:${tls.address().port}`;
  let srv;
  const listen = p => new Promise((ok, no) => { srv = createServer((q, s) => handler(q, s).catch(e => { s.writeHead(500); s.end(String(e)); })); srv.once('error', no); srv.listen(p, '127.0.0.1', ok); });
  await listen(port);
  sim.port = srv.address().port; sim.origin = `http://127.0.0.1:${sim.port}`;
  sim.url = `${sim.origin}/index.html#/needs/${ID}`;
  sim.graphUrl = `${sim.origin}/index.html#/graph/@main`;
  const closeSrv = () => new Promise(r => { srv.closeAllConnections?.(); srv.close(r); });
  sim.failOnce = step => sim.fail.add(step === 'release' ? 'release' : STEPS.indexOf(step) >= 0 ? STEPS.indexOf(step) : step);
  // The engine ends and starts again on the same port: a setup in flight is lost and reads as failed.
  sim.restart = async (downMs = 300) => {
    epoch++; await closeSrv();
    if (disk.state === 'running') { const i = disk.steps.findIndex(s => s === 'running'); if (i >= 0) set(i, 'failed'); disk.state = 'failed'; disk.error = 'The engine restarted in the middle of the setup.'; disk.url = null; }
    await sleep(downMs); await listen(sim.port);
  };
  sim.close = async () => { epoch++; tls.closeAllConnections?.(); tls.close(); await closeSrv(); };
  return sim;
}
