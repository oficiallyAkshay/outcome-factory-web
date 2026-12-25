// The page's frame: the machine menu, the keys dialog, the first-run guide link, the refresh pill and the tool menus.
// The menu and the dialog are state (S.mm, S.help); the draw (draw.js drawBar) shows them.
import { S, invalidate } from '../core/store.js';
import { on, register } from '../core/dispatch.js';
import { $, focusAfterDraw } from '../core/mount.js';
import { go } from '../core/router.js';
import { send, TYPES } from '../core/bridge.js';
import { load } from './load.js';
import { openChangelog } from './whatsnew.js';

// The machine menu: a click on its button opens or closes it; Esc or a click outside closes it; the arrows move.
export function menu(open) {
  S.mm = open; invalidate('bar');
  if (open) focusAfterDraw(() => $('mm-menu')?.querySelector('[role="menuitem"]'));
}
const menuShut = () => { menu(false); focusAfterDraw(() => $('mm-btn')); }; // closed from inside: the focus goes back to its button
export function toggleHelp(open = !S.help) {
  S.help = open; invalidate('bar');
  if (open) focusAfterDraw(() => $('help-body')?.querySelector('[data-help-close]'));
}

// The urgent fixes list: the bar's slot meter opens or closes it; Esc, a click outside it or a pick of a fix closes it.
export function urgentList(open) { if (S.ug === open) return; S.ug = open; invalidate('bar'); }
register('ugopen', () => { urgentList(!S.ug); focusAfterDraw(() => (S.ug ? $('ug-pop')?.querySelector('a') : $('ug-btn'))); });
on('click', e => {
  if (S.ug && !e.target.closest('#ug-btn') && (!e.target.closest('#ug-pop') || e.target.closest('#ug-pop a'))) urgentList(false);
  if (e.target.closest('[data-guide]')) send(TYPES.guide);
  if (e.target.closest('#live')) load();
  if (e.target.closest('#help') && (e.target.id === 'help' || e.target.closest('[data-help-close]'))) toggleHelp(false);
  // A tool menu closes on a pick or on a click outside it.
  for (const d of document.querySelectorAll('details.tpick[open]')) if (!d.contains(e.target) || e.target.closest('[role="menuitemradio"]')) d.open = false;
  // The machine menu.
  if (e.target.closest('#mm-btn')) return menu(!S.mm);
  const it = e.target.closest('[data-mm]');
  if (S.mm && !e.target.closest('#mm-menu')) return menu(false);
  if (!it) return;
  menuShut();
  ({ settings: () => go({ view: 'setup', id: null, ticket: null }), refresh: () => load(), keys: () => toggleHelp(true), log: () => openChangelog() })[it.dataset.mm]?.();
});
on('keydown', e => { if (S.ug && e.key === 'Escape') { urgentList(false); $('ug-btn')?.focus(); } });
// Keys inside the machine menu are the menu's, not the page's: it listens first (capture) and keeps them.
on('keydown', e => {
  if (!S.mm || !e.target.closest?.('#mm')) return;
  const items = [...$('mm-menu').querySelectorAll('[role="menuitem"]')], i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.stopPropagation(); menuShut(); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
  else if (e.key === 'Tab') menu(false);
  else e.stopPropagation(); // letters typed in the menu are not page keys
}, { capture: true });
