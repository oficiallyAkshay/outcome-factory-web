// The icons a view may use (views import only web/ui/*, web/model/* and sibling views).
export { icon } from '../vendor/lucide/icons.js';
// The stop sign: a red octagon with a thin white ring, the one mark of a sign wherever it shows (card, toolbar, Needs you, Home).
export const signSvg = (cls = '') => `<svg class="sign-oct${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.86 1.5h8.28l5.86 5.86v8.28l-5.86 5.86H7.86L2 15.64V7.36z"/><path class="ring" d="M8.37 3.4h7.26l4.97 4.97v7.26l-4.97 4.97H8.37L3.4 15.63V8.37z"/></svg>`;
// The usage-sharing marks and the proof card's Edit (Lucide activity, laptop-minimal, circle-alert, lock, chevron-right, pen, grip-vertical; ISC license), drawn inline
// like the vendored set.
const SHARE = {
  runs: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  setup: '<rect width="18" height="12" x="3" y="4" rx="2"/><path d="M2 20h20"/>',
  problems: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  grip: '<path stroke-width="4" d="M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01"/>', // grip-vertical's six dots, as round caps
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>', // Lucide message-square: no chat yet
  'chat-lines': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M13 8H7"/><path d="M17 12H7"/>', // Lucide message-square-text: a chat exists
  pen: '<path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
};
// The dictation mic and its crossed-out form (Lucide mic and mic-off, ISC license).
const MIC = {
  on: '<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>',
  off: '<path d="M12 19v3"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M16.95 16.95A7 7 0 0 1 5 12v-2"/><path d="M18.89 13.23A7 7 0 0 0 19 12v-2"/><path d="m2 2 20 20"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/>',
};
export const micIcon = (off = false) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MIC[off ? 'off' : 'on']}</svg>`;
export const shareIcon =(name, size = 18) => (SHARE[name] ? `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHARE[name]}</svg>` : '');
