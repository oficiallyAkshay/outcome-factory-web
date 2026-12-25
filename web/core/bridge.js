// The page's messages to the Mac app, as one named list. The whole conversation (these messages, the app's own actions and
// settings keys, and the app's calls into the page: `window.of.*` from ctl/native.js and `window.ofApp` from ctl/setup.js) is
// written down in mac/bridge.json, and tests/bridge.test.mjs checks both the page and the app's sources against it.
export const TYPES = Object.freeze({
  bar: 'bar', // the bar's height and the boxes of its controls, so the app can drag the window from the bar
  guide: 'guide', // open the app's first-run guide
  appGet: 'app:get', // ask for the app's own settings (they come back through window.ofApp)
  appSet: 'app:set', // change one of the app's own settings: { key, value }
  appOp: 'app:op', // run one of the app's own actions: { op }
  save: 'save', // save a file the page holds (a question's report): { name, text }; the app writes it into Downloads
  dictate: 'dictate', // start or stop dictation: { on }; the words come back through window.ofDictate
  grab: 'grab', // grab a screen region (macOS screencapture -i); the app answers through window.of.grabbed
  times: 'times', // the click, read, save and restart timings the window kept: { rows }; the app appends them to the board's window-times file
  voice: 'voice', // record a voice note: { on, keep }; on: false with keep: false drops it. The note comes back through window.ofVoice
});
export const MESSAGE_TYPES = Object.freeze(Object.values(TYPES));

// The app's message handler, when the page runs inside the app; null in a browser.
const handler = () => globalThis.webkit?.messageHandlers?.of ?? null;
export const inApp = () => !!handler();
// The app says it can save a file (mac/main.swift sets it before the page runs); an older app cannot.
export const canSave = () => globalThis.ofSaves === true;
// The app can turn speech into text on the Mac (mac/main.swift sets it before the page runs); a browser or an older app cannot.
export const canDictate = () => globalThis.ofDictates === true;
// The app can record a voice note as m4a with its transcript (mac/main.swift sets it before the page runs).
export const canVoice = () => globalThis.ofVoiceNotes === true;
// The app can grab a screen region (mac/main.swift sets it before the page runs); a browser and an older app cannot.
// The app can append timing rows to the board's state file (mac/main.swift sets it before the page runs).
export const canTimes = () => globalThis.ofTimes === true;
export const canGrab = () => globalThis.ofGrabs === true;

// Send one message. A type outside the list is a typo and throws. In a browser there is nobody to hear it: false.
export function send(type, payload = {}, to = handler()) {
  if (!MESSAGE_TYPES.includes(type)) throw new Error(`Unknown bridge message type: ${type}`);
  if (!to) return false;
  to.postMessage({ type, ...payload });
  return true;
}
