// The Mac app's parts: its one copy of the button markup, drawn by the first-run guide. Pure, no state.
// The page has its own (web/ui/parts.js): the two apps do not share code. The strings are what the guide drew before it came here.

// The button (.btn, styled by appui.css). `kind` is the words after "btn" in the order the guide wrote them ("sm", "pri big", "ghost", ...);
// `attrs` is the attribute text, built and escaped by the caller.
export const button = (kind, attrs, html) => `<button class="btn${kind ? ` ${kind}` : ''}"${attrs ? ` ${attrs}` : ''}>${html}</button>`;
