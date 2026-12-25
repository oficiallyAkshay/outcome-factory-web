// The notes feed (GET /api/notes, the engine's schemas/notes.json) of the 0.12 to 0.20 notes, newest first, as the engine
// carries them: each note's title, sentence, drawn picture and walkthrough steps (the engine
// repository). The demo (?demo) answers the route with it, and the What's new tests read it. The pictures are the files beside
// this one; the live feed links the same drawings as release assets.
const at = name => `fixtures/notes/${name}.svg`;
export const FEED_DATE = '2026-12-12';
export const NOTES_FEED = [
  { version: '0.20.0', title: 'See what a finished outcome did', sentence: 'Open a finished outcome to read what it achieved, what it missed, and its impact numbers, read live.', picture: at('done-report'),
    steps: [{ target: '.oc.done .oc-card', text: 'Click any outcome that is done.', until: 'click' }, { target: '.gside.rep', text: 'What it achieved and missed come first, then its impact numbers.' }] },
  { version: '0.18.0', title: 'Ask about any outcome', sentence: 'Open the Chat tab of an outcome to ask how it is going, and have it file a ticket or an outcome for you.', picture: at('chat-tab'),
    steps: [{ target: '.oc-card', text: 'Click any outcome card.', until: 'click' }, { target: 'a[data-act="gtab:chat"]', text: 'Ask in your own words. Say "file it" to turn an answer into work.', until: 'click' }] },
  { version: '0.15.0', title: 'Your tracker, your statuses', sentence: 'Pick which of your tracker\'s statuses each step uses, and choose when two fit.', picture: at('statuses'),
    steps: [{ target: '.st-nav[data-act="setup:statuses"]', text: 'Every step lists the status it moves a ticket to.', until: 'click' }, { target: '.st-card', text: 'Your pick takes effect at once.' }] },
  { version: '0.13.0', title: 'Use Jira as your board', sentence: 'Point Outcome Factory at a Jira Cloud project, and it moves your issues through their workflow.', picture: at('jira'),
    steps: [{ target: '.st-nav', text: 'Choose Jira Cloud as the board and sign in.' }] },
  { version: '0.12.0', title: 'Turn GitHub issues into work', sentence: 'Label an issue ready, and it gets built and closed when the work is done.', picture: at('github'),
    steps: [{ target: '.st-nav', text: 'Turn on GitHub issues for a repository, then label an issue ready.' }] },
].map(n => ({ ...n, date: FEED_DATE }));
