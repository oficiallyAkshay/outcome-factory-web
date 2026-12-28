// The values that belong to whoever runs this copy of the page, not to the code: one file, web/settings.json, shipped beside the page.
// Every key has a neutral default, so a copy with no file (or an empty one) builds, starts and shows neutral samples.
// A config repository supplies its own web/settings.json; no code changes. Pure: the file's text comes in, the settings go out.

export const DEFAULTS = Object.freeze({
  whatsNewSite: '', // the web page of older release notes; empty hides the "Older releases" link
  'owner.name': '', // the name of whoever runs this copy; empty shows nothing personal
  'cards.reviews': false, // the web page card of a question (changes one at a time in one large picture); ships off
  'owner.account': '', // the account of whoever runs this copy; empty shows nothing personal
  'cards.commands': false, // true draws the Not now list under the open questions of Needs you (model/not-now.js); it ships off
  'cards.npm': false, // true draws the npm setup card on a question that asks for it (model/npm-card.js); it ships off
});

const https = v => { try { const u = new URL(String(v ?? '').trim()); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; } };
const plain = v => (typeof v === 'string' ? v.trim().slice(0, 200) : '');
const flag = v => v === true;
const READ = { 'cards.commands': flag, 'cards.npm': flag, 'cards.reviews': flag, whatsNewSite: https, 'owner.name': plain, 'owner.account': plain };

// The settings in a parsed file: a known key with a good value wins; anything else is the default.
export function ownerSettings(raw) {
  const out = { ...DEFAULTS };
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) for (const [k, read] of Object.entries(READ)) if (k in raw) out[k] = read(raw[k]) || DEFAULTS[k];
  return out;
}

let current = { ...DEFAULTS };
export const settings = () => current;
export const useSettings = raw => (current = ownerSettings(raw));

// Reads settings.json beside the page; a missing, unreadable or odd file leaves the defaults.
export async function loadSettings(fetchFn = globalThis.fetch, url = 'settings.json') {
  try { const r = await fetchFn(url); return useSettings(r?.ok ? await r.json() : null); } catch { return useSettings(null); }
}
