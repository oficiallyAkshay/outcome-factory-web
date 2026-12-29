// The engine of a media run: the newest main of the engine repository on an empty board of its own (in memory, never the live board),
// with one open question for each shape of media, and the hooks the cases call through the run's server (scripts/media/proxy.mjs).
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { seedShapes, seedMany } from './seed.mjs';

export async function startBoard(dir) {
  const load = f => import(pathToFileURL(join(dir, f)).href);
  const [{ open }, { createApi }, { testReplyAgent }, { ask }, { newToken }] = await Promise.all([load('src/db.mjs'), load('src/api.mjs'), load('adapters/agent/test-reply.mjs'), load('src/questions.mjs'), load('src/claim.mjs')]);
  const db = open(':memory:'), token = newToken();
  const api = createApi(db, { token, agent: testReplyAgent({ stepMs: 150 }), log: () => {} });
  await new Promise((ok, no) => { api.once('error', no); api.listen(0, '127.0.0.1', ok); });
  const manifest = seedShapes({ db, ask });
  let lands = 0, many = null;
  const hooks = {
    manifest: () => manifest,
    // A fresh copy of one shape, with new bytes for each picture, so a file that an earlier case loaded cannot hide a late one.
    land: ({ shape, salt }) => { const [m] = seedShapes({ db, ask }, { prefix: `L${++lands}-`, only: shape, salt: Number(salt ?? 100 + lands) }); return m; },
    answered: ({ id }) => ({ open: !!db.openQuestion(id) }),
    'seed-many': () => { many ??= seedMany({ db, ask }); return { ids: many, hashes: many.flatMap(id => (db.openQuestion(id)?.body?.attachments ?? []).map(a => a.hash)) }; },
  };
  return { db, token, hooks, get port() { return api.address().port; }, close: () => { api.close(); api.closeAllConnections?.(); } };
}
