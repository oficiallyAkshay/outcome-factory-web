// The page press: Open page asks the engine first (POST tickets/<id>/page/press { round, url }). The engine answers { ok: true, press }
// when the page answers, or { ok: false, reason } with one sentence. Only an ok opens the page; the page then reports the end of the press
// (POST tickets/<id>/page/press/end { press, loaded: true }). An engine older than PRESS_API has no route: the plain link stays.
// Pure: no state, no DOM.
export const PRESS_API = '0.14.0', PRESS_TIMEOUT_MS = 10000;
const parts = v => String(v ?? '').split('.').map(n => Number.parseInt(n, 10) || 0);
export function canPress(engine) {
  if (!engine?.api) return false;
  const [a, b] = [parts(engine.api), parts(PRESS_API)];
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}
// The press state is kept in the page's preview map: one entry for each page of a ticket, and one flag for the route.
export const pressKey = (id, href) => `pg:${id}:${href}`;
export const PRESS_ROUTE = 'pg:route';
