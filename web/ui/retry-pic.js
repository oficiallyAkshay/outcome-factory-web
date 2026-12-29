// The one part that keeps a picture asking until it loads: the What's new card and its large view use it (a question's pictures can too).
// A picture marked data-retry that fails is hidden at once (never the broken-image mark), then asked for again with a growing wait: a
// 503 or a dropped connection is the engine away, so it asks again until the picture loads or the page lets it go; a 404 is final.
// Pure of the page's state: a test gives its own fetch and pause.
import { pause } from '../core/times.js';
import { READ_RETRY_MIN_MS, READ_RETRY_MAX_MS } from '../core/timing.js';

export const picAttr = ' data-retry="1"';
let ask = (url) => globalThis.fetch(url, { cache: 'no-store' });
export const useAsk = f => { ask = f; };

// What the picture's address answers: 'ok', 'gone' (a 404: final) or 'away' (anything else, asked again).
async function answer(url) {
  try { const r = await ask(url); return r.ok ? 'ok' : r.status === 404 ? 'gone' : 'away'; } catch { return 'away'; }
}

// Called with the picture that failed to load.
export async function retryPic(img) {
  if (img.dataset.state) return; // one loop for each picture
  img.dataset.state = 'wait';
  const url = img.getAttribute('src');
  for (let n = 0; img.isConnected !== false; n++) {
    const a = await answer(url);
    if (a === 'gone') { img.dataset.state = 'gone'; return; }
    if (a === 'ok') { delete img.dataset.state; img.src = ''; img.setAttribute('src', url); return; }
    await pause(Math.min(READ_RETRY_MAX_MS, READ_RETRY_MIN_MS * 2 ** n));
  }
}

// One listener for every such picture on the page (an image error does not bubble: it is caught on the way down).
export function watchPictures(doc = globalThis.document) {
  doc?.addEventListener?.('error', e => { if (e.target?.dataset?.retry) retryPic(e.target); }, true);
}
