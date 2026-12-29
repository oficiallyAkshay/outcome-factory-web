// The one list of chat cases. Objects, routes and states are built from the contracts, so a new one with no test turns the check red;
// the flows and failures are written by hand. Each case has a key, and its test names that key in square brackets: test('[key] ...').
import { CONTRACT_KINDS, CONTRACT_ROUTES } from '../web/chat-contracts.js';
import { STATES } from '../web/model/chatpanel.js';

const BROWSERS = ['chrome', 'webkit'];
const MAC = ['chrome', 'webkit', 'mac-app'];

export const FLOWS = [
  ['flow.answer', 'A question is sent and the reply shows'],
  ['flow.stream-slow', 'A slow reply shows part by part'],
  ['flow.stop-halfway', 'Stop keeps the part that came'],
  ['flow.fail-retry', 'A failed send keeps the text and Try again sends it'],
  ['flow.switch-object', 'A reply on its way stays with its own object'],
  ['flow.press-log', 'Every open of the panel logs a start and an end'],
  ['flow.restart', 'The chat is read again after an engine restart', MAC],
  ['flow.screen-grab', 'A screen grab is attached to a message', MAC],
  ['flow.microphone', 'Dictation fills the box', MAC],
  ['flow.keys', 'Enter sends and Shift+Enter breaks the line', MAC],
];

export function buildCases() {
  const cases = [];
  for (const kind of CONTRACT_KINDS) for (const route of CONTRACT_ROUTES) cases.push({ key: `object.${kind}.${route}`, text: `${kind}: the ${route} route`, places: BROWSERS });
  for (const state of STATES) cases.push({ key: `state.${state}`, text: `The ${state} state is drawn`, places: BROWSERS });
  for (const [key, text, places = BROWSERS] of FLOWS) cases.push({ key, text, places });
  return cases;
}

// Cases whose test needs a real engine, a second browser engine or the Mac app. They have no in-process test yet, so a result file
// names them skipped (never passed). Each one waits for the real-engine run, and shrinks the list as that run gains them.
export const NEEDS_REAL_RUN = ['flow.restart', 'flow.screen-grab', 'flow.microphone', 'flow.keys'];

// Cases the Mac app run (scripts/chat-mac/run.mjs) shows red today for a reason in the chat box, never in the run: the chat panel draws no
// Grab a screen region item and no microphone button, and Enter does not send, yet. The result file lists them as failed, and the run does not fail the job for them.
// Take a case off this list when the panel carries it.
export const KNOWN_RED = [
  { key: 'flow.screen-grab', why: 'the chat box has no Grab a screen region item' },
  { key: 'flow.microphone', why: 'the chat box has no microphone button' },
  { key: 'flow.keys', why: 'Enter does not send: the box is a plain textarea in a form drawn from static markup' },
];

// The cases with no test that names them, among the test sources given as { file: text }.
export function untested(cases, sources, exempt = NEEDS_REAL_RUN) {
  // A test that names its key by a template over the kinds or the states names each one of them.
  const text = Object.values(sources).join('\n').replace(/\[[^\]\n]*\$\{(kind|state)\}[^\]\n]*\]/g, t => (t.includes('${kind}') ? CONTRACT_KINDS : STATES).map(v => t.replace(/\$\{(kind|state)\}/g, v)).join(' '));
  return cases.filter(c => !exempt.includes(c.key) && !text.includes(`[${c.key}]`)).map(c => c.key);
}
