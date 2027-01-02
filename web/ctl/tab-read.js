// A tab click reads the page again: the values already on it stay, drawn at full strength, and a rail sweeps the page until the read lands
// (app.css .reading). S.vread names the page being read. The demo answers from memory, so there the read is one call through its (maybe
// slowed) answer, which is what ?demo&slow=<ms> lets a reviewer look at.
import { S, invalidate } from '../core/store.js';
import { optional } from '../core/api.js';
import { readMeters } from './meters-read.js';
import { readHome } from './home.js';

const PAGES = ['home', 'graph', 'learning'];
const demo = () => new URLSearchParams(globalThis.location?.search ?? '').has('demo');
export function tabRead(view) {
  if (!PAGES.includes(view)) return;
  const read = demo() ? optional('config').catch(() => null)
    : view === 'home' ? readHome() : view === 'graph' ? Promise.resolve(readMeters()) : optional('lessons').then(x => { if (x !== undefined) S.lessons = x; });
  if (!demo() && view === 'home') return; // Home marks its own read (ctl/home.js H.reading)
  S.vread = view; invalidate();
  Promise.resolve(read).catch(() => {}).finally(() => { if (S.vread === view) { S.vread = null; invalidate(); } });
}
