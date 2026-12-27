import { esc } from './html.js';

// The page's parts: one copy of each button, badge and dialog. Every screen draws these through here, so one change is one edit.
// Pure markup, no state. The strings are what the screens drew before they came here: the look of the page does not change.
// Two controls that look different stay two kinds of one part (named in scripts/kit-parts.mjs PAIRS), never one new look.

// The button. `kind` is the words after "btn" in the order the screen wrote them: "sm", "acc", "ghost", "lg", "sm ghost", ...
// `attrs` is the attribute text, built and escaped by the caller. tag 'a' draws a link; type null draws a button with no
// type (a form's submit).
export const button = (kind, attrs, html, { tag = 'button', type = tag === 'button' ? 'button' : null } = {}) =>
  `<${tag}${type ? ` type="${type}"` : ''} class="btn${kind ? ` ${kind}` : ''}"${attrs ? ` ${attrs}` : ''}>${html}</${tag}>`;

// The second kind of button: the small toolbar button of the graph and home views.
export const toolButton = (kind, attrs, html, { tag = 'button' } = {}) => `<${tag}${tag === 'button' ? ' type="button"' : ''} class="tbtn${kind ? ` ${kind}` : ''}"${attrs ? ` ${attrs}` : ''}>${html}</${tag}>`;

// The badge, in its two kinds: the filter chip (pressed or not) and the status pill.
export const chip = (attrs, html) => `<button type="button" class="chip"${attrs ? ` ${attrs}` : ''}>${html}</button>`;
export const pill = (kind, attrs, html) => `<span class="pill${kind ? ` ${kind}` : ''}"${attrs ? ` ${attrs}` : ''}><i></i>${html}</span>`;

// The dialog and its scrim: the dimmed sheet with one window on it.
export const dialog = (attrs, html, { cls = '', scrim = 'scrim' } = {}) => `<div class="${scrim}"><div class="dialog${cls ? ` ${cls}` : ''}"${attrs ? ` ${attrs}` : ''}>${html}</div></div>`;

// The row of a settings card: its title and hint on the left (`hintHtml` is markup the caller has escaped), its control on the right,
// then any `extra` markup below. `cls` adds the screen's own hook classes.
export const settingRow = (title, hintHtml, control, extra = '', cls = '') =>
  `<div class="st-row${cls ? ` ${cls}` : ''}"><div class="st-t"><b>${esc(title)}</b>${hintHtml ? `<span>${hintHtml}</span>` : ''}</div><div class="st-c">${control}</div>${extra}</div>`;

// A settings row with its own contents: a bordered line of a settings card. `cls` adds the screen's own hook classes.
export const rowBox = (cls, html) => `<div class="st-row${cls ? ` ${cls}` : ''}">${html}</div>`;

// The card of the settings screens: a bordered box that holds rows. `cls` adds the screen's own hook classes ("st-factory", ...).
export const card = (cls, html) => `<div class="st-card${cls ? ` ${cls}` : ''}">${html}</div>`;
