// The engine of the Mac app's chat case run: node scripts/chat-mac/engine.mjs <engine folder> <database file> <port|0> [token]
// It is the engine's test engine (the test reply agent, no model) on a database file, so a restart keeps the chat, with one open question
// T-1 asked once. It prints one line of JSON, {"url","token","pid"}, and runs until it is killed.
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';

const [dir, file, port = '0', given] = process.argv.slice(2);
const load = name => import(pathToFileURL(join(resolve(dir), name)).href);
const { open } = await load('src/db.mjs'), { createApi } = await load('src/api.mjs'), { newToken } = await load('src/claim.mjs');
const { testReplyAgent } = await load('adapters/agent/test-reply.mjs'), { ask } = await load('src/questions.mjs');
const db = open(file), token = given || newToken();
if (!db.openQuestion?.('T-1')) {
  db.upsertTicket({ id: 'T-1', source: 'chat-case' });
  ask(db, 'T-1', { text: 'Which colour?', choices: ['Blue', 'Green'], need: { kind: 'ticket' }, suggestion: 'Blue', evidence: ['a chat case'] });
}
// The page's question chat answers through agent.complete (POST /api/questions/:id/chat); the test reply agent streams, so its pieces are joined into the JSON the route reads.
const reply = testReplyAgent({ stepMs: 150 });
const agent = { ...reply, async complete(prompt, opts) { let text = ''; for await (const piece of reply.stream(prompt, opts)) text += piece; return JSON.stringify({ reply: text.trim() }); } };
const api = createApi(db, { token, agent, log: () => {} });
await new Promise((ok, no) => { api.once('error', no); api.listen(Number(port), '127.0.0.1', ok); });
console.log(JSON.stringify({ url: `http://127.0.0.1:${api.address().port}`, token, pid: process.pid }));
