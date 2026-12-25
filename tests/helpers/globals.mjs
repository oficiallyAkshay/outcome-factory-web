// A test that patches globals gets one restore that puts each back (or deletes one that was absent), whatever step failed.
const KEYS = ['setTimeout', 'setInterval', 'history', 'fetch', 'addEventListener', 'removeEventListener', 'dispatchEvent'];
export function snapshotGlobals(keys = KEYS) {
  const had = keys.map(k => [k, Object.prototype.hasOwnProperty.call(globalThis, k), globalThis[k]]);
  const err = console.error, warn = console.warn;
  return () => {
    for (const [k, present, v] of had) { if (present) globalThis[k] = v; else delete globalThis[k]; }
    console.error = err; console.warn = warn;
  };
}
