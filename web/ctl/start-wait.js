// A read that never answers: after 10 seconds the page says so instead of showing a skeleton forever. The wait ends with the first answer,
// and it starts again while the engine answers parts of the read (a big board is read in pages): only a silent engine is "not answering".
import { S, invalidate } from '../core/store.js';
import { answered } from '../core/api.js';
import { START_TIMEOUT_MS } from '../core/timing.js';

let timer = null;
export const stopStartWait = () => { clearTimeout(timer); timer = null; };

// `setLive` comes from ctl/load.js, which imports this file: passed in, so the two do not import each other.
export function armStartWait(setLive, seen = answered.n) {
  timer = setTimeout(() => {
    timer = null;
    if (S.live !== 'loading') return;
    if (answered.n > seen) return armStartWait(setLive, answered.n);
    S.error = `Outcome Factory did not answer in ${START_TIMEOUT_MS / 1000} seconds.`; setLive('offline'); invalidate();
  }, START_TIMEOUT_MS);
}
