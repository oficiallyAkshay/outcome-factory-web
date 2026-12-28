// The notes feed (GET /api/notes, the engine's schemas/notes.json) of the 0.12 to 0.20 notes, newest first, as the engine
// carries them: each note's title, sentence, drawn picture (the engine
// repository). The demo (?demo) answers the route with it, and the What's new tests read it. The pictures are the files beside
// this one; the live feed links the same drawings as release assets.
const at = name => `fixtures/notes/${name}.svg`;
export const FEED_DATE = '2026-12-12';
export const NOTES_FEED = [
  { version: '0.20.0', title: 'See what a finished outcome did', sentence: 'Open a finished outcome to read what it achieved, what it missed, and its impact numbers, read live.', picture: at('done-report') },
  { version: '0.18.0', title: 'Ask about any outcome', sentence: 'Open the Chat tab of an outcome to ask how it is going, and have it file a ticket or an outcome for you.', picture: at('chat-tab') },
  { version: '0.15.0', title: 'Your tracker, your statuses', sentence: 'Pick which of your tracker\'s statuses each step uses, and choose when two fit.', picture: at('statuses') },
  { version: '0.13.0', title: 'Use Jira as your board', sentence: 'Point Outcome Factory at a Jira Cloud project, and it moves your issues through their workflow.', picture: at('jira') },
  { version: '0.12.0', title: 'Turn GitHub issues into work', sentence: 'Label an issue ready, and it gets built and closed when the work is done.', picture: at('github') },
].map(n => ({ ...n, date: FEED_DATE }));
