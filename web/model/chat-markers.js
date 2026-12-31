// The markers the chat press (the engine's browser driver) looks for on the cards and in the chat panel. One list, read by the views
// that draw them and by the test that checks every one is drawn.
export const CHAT_MARKERS = {
  proof: 'data-proof',          // a proof card's element that a press clicks to select it; its value is "<outcome>:<line>"
  question: 'data-question',    // a question card's element that a press clicks to select it; its value is the ticket id
  open: 'data-chat-open',       // the Chat button in each card header
  field: 'data-chat-field',     // the chat's message field
  send: 'data-chat-send',       // the chat's Send button
  closed: 'data-chat-closed',   // the note of a chat that is closed
  version: 'data-chat-version', // an element that holds the chat code's fingerprint
};

// The chat code's fingerprint: the panel's version.
export const chatFingerprint = version => `chat-${version}`;

// The vendored panel draws its own names (data-cp-*); the markers are added on its markup, so the bundle stays as built.
const SUBMIT = new RegExp('<' + 'button\\b(?=[^>]*type="submit")(?![^>]*data-chat-send)', 'g');
export function markPanelHtml(html, version) {
  return html
    .replace(/<textarea\b(?![^>]*data-chat-field)/g, `<textarea ${CHAT_MARKERS.field}`)
    .replace(SUBMIT, `<${'button'} ${CHAT_MARKERS.send}`)
    .replace(/<p\b(?=[^>]*class="[^"]*\bcp-closed\b)/g, `<p ${CHAT_MARKERS.closed}`)
    .replace(/^<div class="cp-wrap"/, `<div class="cp-wrap" ${CHAT_MARKERS.version}="${chatFingerprint(version)}"`);
}
