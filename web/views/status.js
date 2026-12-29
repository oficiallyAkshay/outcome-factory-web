// The page's frame and its whole-page states: the machine menu, the tab bar, the live pill, the missing-routes pill, and the
// views that say the engine is paused, loading, empty, or older than the page.
import { icon } from '../ui/icons.js';
import { liveLine, errorCode, errorReason } from '../model/status.js';
import { tabRoute } from '../model/route.js';
import { esc } from '../ui/html.js';
import { rel } from '../ui/time.js';
import { productLabel } from '../model/update.js';

// ---- Machine menu -----------------------------------------------------------------------------------------

// The menu at the top right: the machine's name, and what you do to the app as a whole. App-only rows need the macOS app.
// `version` is the one Outcome Factory version (model/update.js newestVersion); it heads the menu when known.
export function machineMenuHtml({ name, open = false, app = false, version = '' }) {
  const row = (act, ico, label, key = '') => `<button type="button" role="menuitem" data-mm="${act}">${icon(ico)}<span>${esc(label)}</span>${key ? `<kbd>${esc(key)}</kbd>` : ''}</button>`;
  const attrs = `id="mm-btn" aria-haspopup="menu" aria-expanded="${open}" aria-controls="mm-menu"`;
  const btn = `<button type="button" class="mm-btn" ${attrs}>${icon('laptop')}<span>${esc(name)}</span>${icon('chevron-down', 14)}</button>`;
  return `${btn}
    <div class="mm-menu" id="mm-menu" role="menu" aria-label="${esc(name)}"${open ? '' : ' hidden'}>
      ${version ? `<p class="mm-ver" role="presentation">${esc(productLabel(version))}</p><hr>` : ''}
      ${row('settings', 'settings', 'Settings', app ? '⌘,' : '')}
      ${row('refresh', 'refresh-cw', 'Refresh', app ? '⌘R' : 'r')}
      ${row('keys', 'keyboard', 'Keyboard shortcuts', '?')}
      ${row('log', 'scroll-text', 'Changelog')}
    </div>`;
}

// ---- Bar --------------------------------------------------------------------------------------------------

// Setup is not a tab: it opens from the machine menu. The graph is home; the outcome list and Learning sit beside it.
// Runs is no tab: an outcome's Activity tab shows its runs. Needs you opens from the graph's beacon and from an outcome.
export const VIEW_LABEL = { home: 'Home', graph: 'Graph', learning: 'Learning' };
export function tabsHtml(view, needs, saved = {}, from = null) {
  const fallback = v => `#/${v}`;
  const href = v => esc(tabRoute(saved, v, fallback(v))); // a tab goes back to the page it last showed
  const current = v => (view === v || (view === 'needs' && v === (from ?? 'graph')) ? 'aria-current="page"' : '');
  return Object.entries(VIEW_LABEL).map(([v, l]) => `<a href="${href(v)}" ${current(v)}>${l}</a>`).join('');
}
// On Settings the tab bar holds only the way back and the title.
export const settingsBarHtml = back => `<a class="vback" href="${esc(back)}" aria-label="Back">${icon('chevron-left')}<span>Back</span></a><h1 class="vtitle">Settings</h1>`;
// The live pill's inner content (the bar owns the pill element and its tone class).
export function liveHtml(state, lastOk, error = null, runsOld = null, cut = false) {
  if (state !== 'offline' && !runsOld && cut) return '<i></i>Showing the first 20,000 tickets · the list is cut'; // the read stopped at its cap
  if (state !== 'offline' && runsOld) return `<i></i>Running work is old · data from ${rel(runsOld, 'ago')}`; // the read of the runs failed: the last runs stay drawn
  const word = esc(liveLine(state, null, state === 'offline' ? errorCode(error) : null).word);
  return `<i></i>${word}${state === 'offline' && lastOk ? ` · data from ${rel(lastOk, 'ago')}` : ''}`;
}

// The routes this engine lacks, named in the bar so a missing route never reads as empty data.
export function missingHtml(missing) {
  const list = [...(missing ?? [])].filter(k => k !== 'version' && k !== 'meters' && k !== 'notes').map(k => `/api/${k}`); // an engine without the version route gets the too-old view instead; one without meters shows none, one without notes shows no What's new
  if (!list.length) return '';
  const word = list.length === 1 ? `${esc(list[0])} missing` : `${list.length} routes missing`;
  return pill('bad', `role="status" title="${esc(list.join(', '))}"`, word);
}

// ---- Whole-page states ------------------------------------------------------------------------------------

// The Outcome Factory mark (web/ui/mark.js, the one copy). Its class sets the look: dmark pulses its key (the engine is down), upd-mark is the
// update window's (busy pulses the key). The mark is always whole: only the amber key's opacity moves, and reduced motion keeps it still.
export { markSvg } from '../ui/mark.js';
import { markSvg } from '../ui/mark.js';
import { button, pill } from '../ui/parts.js';

// A view whose route the engine does not have (a 404): the engine is older than the page. Say so, never an empty view.
// engine is GET /api/version, or null for an engine older than that route.
export const tooOldHtml = (what, engine) => {
  const name = engine?.version ? `Outcome Factory ${esc(engine.version)}` : 'This Outcome Factory';
  return `<div class="body"><p class="zero">${name} cannot show ${esc(what)} yet. Update it to the newest version.</p></div>`;
};
// The engine does not answer: the whole page says so, with no old data, since nothing on it can be acted on.
// An answer with an HTTP error code is not silence: it says so, with the code, and leaves out the address that was read.
export const pausedHtml = ({ error = '' } = {}) => {
  const code = errorCode(error), reason = errorReason(error);
  const mark = markSvg('dmark');
  const head = `<h2>${code ? 'Outcome Factory hit an error' : 'Outcome Factory is not answering'}</h2>`;
  const state = pill('bad', 'role="status"', code ? `Error ${code}` : 'Not answering'); // the one status pill: the bar's two stand down on this screen
  const how = 'Start the engine or check its address, then try again. It tries again every 5 seconds.';
  return `<div class="center paused down" role="alert">${mark}${state}${head}<p>${how}</p>${reason ? `<p class="f">It said: ${esc(reason)}</p>` : ''}${button('acc lg', `data-act="retry"`, 'Try again')}${!code && error ? `<p class="f">${esc(error)}</p>` : ''}</div>`;
};
export const loadingHtml = () => '<div class="body" aria-busy="true"><div class="skel" style="width:40%;height:22px"></div>'
  + '<div class="skel" style="width:70%"></div><div class="skel" style="width:60%"></div></div>';
// An outcome before the first read: its own header, tabs and Done-when boxes as a skeleton.
export const paneLoadingHtml = () => '<div class="body" aria-busy="true" style="gap:var(--s3)"><div class="skel" style="width:60px;height:10px"></div><div class="skel" style="width:52%;height:24px"></div>'
  + '<div class="skel" style="width:140px"></div><div style="display:flex;gap:var(--s4);margin:var(--s3) 0 var(--s4)">' + [70, 80, 40, 60, 60].map(w => `<div class="skel" style="width:${w}px"></div>`).join('') + '</div>'
  + '<div class="skel" style="width:90%"></div><div class="skel" style="width:70%;margin-bottom:var(--s4)"></div>' + [1, 2, 3].map(() => '<div class="skel" style="height:44px;border-radius:var(--r)"></div>').join('') + '</div>';
export const noOutcomesHtml = () => `<div class="center"><h2>No outcomes yet</h2>${button('acc', `href="#/new"`, `New outcome <kbd>c</kbd>`, { tag: 'a' })}</div>`;
