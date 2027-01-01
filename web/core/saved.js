import { authedFetch } from './api.js';
import { timeCall } from './times.js';

// A save that builds its own request (a chat action, a chat press) is a save like any other: timed from the ask to the answer, a refusal is ok false,
// and a call that throws is a row too. `url` holds `/api/<route>`; the row names the route with its ids as {id}.
export async function savedFetch(url, init = {}) {
  const method = (init.method ?? 'POST').toUpperCase(), path = String(url).replace(/^.*?\/api\//, '');
  const done = timeCall(method, path);
  try {
    const r = await authedFetch(url, init);
    done(r.ok ? undefined : { error: new Error(`HTTP ${r.status}`), status: r.status });
    return r;
  } catch (e) { done({ error: e, status: e?.status }); throw e; }
}
