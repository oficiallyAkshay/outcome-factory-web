import { STAGE_WORD } from './cells.js';
import { clock } from './words.js';

// A ticket's "why" is a code and its facts from the controller (ctl/load.js); these are its words. whyNot (model/tickets.js) hands over { tone, text }.
const WHY_WORDS = {
  'answer-paused': () => 'Your answer is in. It continues when Outcome Factory is no longer paused.',
  'answer-in': () => 'Your answer is in. It continues at the next check.',
  'wait-check': () => `${STAGE_WORD.held}: a merge, tests or a rate limit. It continues without you.`,
  'step-wait': w => `The ${w.step || 'current'} step waits on a check${w.error ? `: ${String(w.error).replace(/;.*$/, '')}` : ''}.${w.retryAt ? ` It tries again at ${clock(w.retryAt)}.` : ''}`,
  explain: w => w.text, // the engine's own explanation, as it is
  engine: w => `${w.text[0].toUpperCase()}${w.text.slice(1)}.`,
};
export const whyOf = w => (w?.code ? { tone: w.tone ?? (w.code === 'engine' && /question/.test(w.text) ? 'ask' : 'neutral'), text: (WHY_WORDS[w.code] ?? (() => ''))(w) } : w);
