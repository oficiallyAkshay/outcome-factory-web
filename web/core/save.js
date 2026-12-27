// One way to send a save (an answer, a pause, a slot count, a move, a sign, a line edit).
// The caller shows the new state first, then calls send(); a refusal throws, and the caller puts the old state back and says why.
// - Each save has one idempotency-key; a send again (engine away, window opened again) carries the same one.
// - The same save asked again while it is on its way sends nothing more and answers with the first one.
// - A save sent while the engine is away waits: S.saveWaits says so, it is kept in the window's storage and sent once when the
//   engine answers (a timer, the browser coming online, or the window opening: resumeSaves).
import { S, invalidate } from './store.js';
import { post } from './api.js';
import { now } from './times.js';
import { KEYS, getJson, setJson } from './persist.js';
import { SAVE_RETRY_MS } from './timing.js';

const inflight = new Map(); // what is being sent now: signature -> promise
const same = new Map();     // signature -> its one idempotency-key while the save lives
let n = 0, timer = null;
const newKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${(++n).toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const sigOf = (path, body, method) => `${method} ${path} ${JSON.stringify(body ?? null)}`;

// The engine did not answer (no status, or a gateway that has no engine behind it (503, 504)): the save waits. Any other answer is the engine's own.
export const away = err => !err?.status || [0, 503, 504].includes(err.status);

export const WAITS = 'The engine is away. Your change is kept and goes when it is back.';
const queued = () => getJson(KEYS.saveQueue, []);
const keep = list => setJson(KEYS.saveQueue, list);
const add = e => keep([...queued().filter(x => x.id !== e.id), e]);
const drop = id => keep(queued().filter(x => x.id !== id));

function again() {
  clearTimeout(timer); timer = null;
  if (!Object.keys(S.saveWaits).length) return;
  timer = setTimeout(retryNow, SAVE_RETRY_MS); timer.unref?.();
}
const waiting = new Map(); // signature -> { e, wake } of each save that waits
export function retryNow() { for (const w of [...waiting.values()]) w.wake(); }
globalThis.addEventListener?.('online', retryNow);

// Send one save. Answers with the engine's answer, or throws the engine's refusal. While the engine is away it does not answer: the
// save waits (S.saveWaits[sig]) and goes again with its own key.
export function send(path, body, method = 'PUT', { id } = {}) {
  const sig = sigOf(path, body, method);
  if (inflight.has(sig)) return inflight.get(sig);
  const e = { id: id ?? same.get(sig) ?? newKey(), path, body, method };
  same.set(sig, e.id);
  const run = async () => {
    let tried = 0, since = now(); // the first try's start: a try after the engine was away is timed from it (core/times.js)
    for (;;) {
      try {
        const r = await post(path, body, method, { key: e.id, since: tried++ ? since : undefined });
        return r;
      } catch (err) {
        if (!away(err)) throw err;
        S.saveWaits[sig] = true; add(e); S.hmsg = WAITS; invalidate(); again();
        await new Promise(res => waiting.set(sig, { e, wake: res }));
        waiting.delete(sig);
      }
    }
  };
  const p = run().finally(() => { inflight.delete(sig); same.delete(sig); waiting.delete(sig); drop(e.id); if (S.saveWaits[sig]) { delete S.saveWaits[sig]; if (S.hmsg === WAITS) S.hmsg = null; invalidate(); } });
  inflight.set(sig, p);
  return p;
}

// The window opens: every save that waited when it closed is sent, once, with the key it had.
export function resumeSaves() {
  const sent = [];
  for (const e of queued()) {
    if (inflight.has(sigOf(e.path, e.body, e.method))) continue;
    sent.push(send(e.path, e.body, e.method, { id: e.id }).catch(() => {}));
  }
  return Promise.all(sent);
}
export const waitsFor = (path, method = 'PUT') => Object.keys(S.saveWaits).some(k => k.startsWith(`${method} ${path} `));
// For a test: the window closes, and what it held in memory goes; the storage stays.
export function closeWindow() { clearTimeout(timer); inflight.clear(); same.clear(); waiting.clear(); }
