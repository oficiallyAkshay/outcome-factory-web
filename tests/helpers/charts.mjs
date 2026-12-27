// Example charts, one of each form of the step panel (model/step-panel.js `chart`).
export const d = (n, h = 14) => Date.UTC(2026, 11, n, h, 0); // 14:00 UTC is 9:00 AM Eastern
export const pt = (n, v, ok = false, extra = {}) => ({ t: d(n), v, ok, kind: 'value', ...extra });
export const unread = (n, reason = 'the page answered 503') => ({ t: d(n), v: null, ok: false, kind: 'unread', reason });
export const skipped = (n, reason = 'the queue was paused') => ({ t: d(n), v: null, ok: false, kind: 'skipped', reason });
export const chart = (form, points, extra = {}) => ({ form, points, goal: { comparison: '<=', number: 0, unit: 'count' }, unit: 'count', window: null, items: [], itemsCut: 0, baseline: null, ...extra });
const item = (name, ok) => ({ name, ok, url: null });
export const FORMS = {
  fall: chart('fall', [pt(18, 64), pt(20, 49, false, { kind: 'miss' }), unread(22), pt(24, 16)], { unit: 'files left' }),
  climb: chart('climb', [pt(15, 0), pt(19, 12), skipped(21), pt(25, 31)], { goal: { comparison: '>=', number: 100, unit: 'count' } }),
  limit: chart('limit', [pt(19, 48, true), pt(22, 73), unread(23), pt(26, 41, true)], { goal: { comparison: '<=', number: 60, unit: 'seconds' }, unit: 'seconds' }),
  streak: chart('streak', [pt(23, 3)], { goal: { comparison: '>=', number: 7, unit: 'count' }, items: [item('Run 41', true), item('Run 42', false), item('Run 43', true), item('Run 44', true)] }),
  share: chart('share', [pt(20, 90), pt(26, 94)], { goal: { comparison: '>=', number: 98, unit: 'percent' }, unit: 'percent' }),
  change: chart('change', [pt(26, 1.2, true)], { goal: { comparison: '<=', number: 1.5, unit: 'seconds' }, unit: 'seconds', baseline: { value: 3.4, made: d(18), beforeWork: true } }),
  list: chart('list', [pt(26, 2)], { items: [{ name: 'Mac with Apple chip', ok: true, url: 'https://example.com/run/1' }, { name: 'Windows laptop', ok: false }, { name: 'Older Intel Mac', ok: null }], itemsCut: 2 }),
  yesno: chart('yesno', [pt(24, 0, false, { kind: 'miss' }), pt(25, 1, true, { kind: 'ok' }), unread(26)], { goal: { comparison: '=', number: null, unit: null }, unit: '' })
};
