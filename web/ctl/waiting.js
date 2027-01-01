import { invalidate } from '../core/store.js';
import { setWaiting } from '../model/waiting.js';

let seen = '';
async function read() {
  try {
    const text = await (await fetch(new URL(`../waiting.json?t=${Date.now()}`, import.meta.url))).text();
    if (text === seen) return;
    seen = text; setWaiting(JSON.parse(text).lines); invalidate('all');
  } catch { /* no file yet */ }
}
read(); setInterval(read, 30_000);
