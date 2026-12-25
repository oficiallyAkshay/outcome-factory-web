// The three sample stories the guide plays, taken from the website's demo (site/story3.js): the goal, the outcome's
// Done when lines, its stages, what it learns along the way, the one question it asks, the line a verdict finds not
// met, and the outcome a pass starts. Stage positions are world pixels for the graph (film.js).
// Learning groups: soul, taste, workflow, repo.

export const GROUPS = [
  ['soul', 'Soul', 'Who you are and what you are building for'],
  ['taste', 'Taste', 'How you like things'],
  ['workflow', 'Workflow', 'How the work should run'],
  ['repo', 'Repository', 'Facts about this codebase'],
];

const COL = [500, 850, 1200];

export const STORIES = {
  climb: {
    key: 'climb', chip: 'Build a game', lane: 'Games', id: 'OF-41',
    pitch: 'Ship the game I sketched at fourteen.',
    goal: 'Build the game I sketched at fourteen. Get it on the App Store, and keep going until 100 people play it.',
    lines: ['The game from your page plays start to end', 'It is live on the App Store', '100 people play it'],
    stages: [
      { k: 'plan', id: 'OF-42', name: 'The plan', x: COL[0], y: 150, deps: [], checks: ['You pick the kind of game', 'Every level sketched out'] },
      { k: 'build', id: 'OF-43', name: 'Build the game', x: COL[1], y: 20, deps: ['plan'], checks: ['The world and 8 levels are made', 'Controls and sound work'] },
      { k: 'store', id: 'OF-44', name: 'Store page', x: COL[1], y: 280, deps: ['plan'], checks: ['Icon and screenshots ready', 'Trailer cut, page put together'] },
      { k: 'test', id: 'OF-45', name: 'Playtest', x: COL[2], y: 136, deps: ['build', 'store'], checks: ['200 test runs played', 'No level stops most testers', 'Every level retested'] },
    ],
    learned: [
      { from: 'plan', g: 'soul', t: 'Built for the kid who sketched it' },
      { from: 'plan', g: 'taste', t: 'Calm over fast' },
      { from: 'build', g: 'repo', t: 'Levels load from one file' },
    ],
    q: {
      stage: 'test', line: 1, id: 'OF-47',
      title: 'Most testers fail level 4. Make it easier, or keep it?',
      choices: [{ label: 'Easier', detail: 'Lower the jumps on level 4' }, { label: 'Keep it', detail: 'Most testers stop there' }],
      sug: 0, why: [1, 0],
      answers: [{ g: 'taste', t: 'Forgiving early levels' }, { g: 'soul', t: 'The game should feel earned' }],
    },
    fail: { stage: 'test', line: 2, file: 'Retest level 4' },
    next: { id: 'OF-52', title: 'The Climb is on Google Play', lines: ['Controls work on touch', 'Live on Google Play'] },
    other: 'app', hours: 212, asks: 4,
  },

  app: {
    key: 'app', chip: 'Launch a paid app', lane: 'Apps', id: 'OF-61',
    pitch: 'Turn my invoicing sheet into a paid app.',
    goal: 'Turn my invoicing spreadsheet into an app freelancers pay for. Keep going until 20 of them are paying.',
    lines: ['The app matches your sheet and sends invoices', 'Freelancers can pay, and get refunds', '20 of them are paying'],
    stages: [
      { k: 'app', id: 'OF-62', name: 'The app', x: COL[0], y: 150, deps: [], checks: ['Invoices match the sheet', 'Sends a PDF by email'] },
      { k: 'billing', id: 'OF-63', name: 'Billing', x: COL[1], y: 20, deps: ['app'], checks: ['Card payments work', 'Refunds work'] },
      { k: 'landing', id: 'OF-64', name: 'Landing page', x: COL[1], y: 280, deps: ['app'], checks: ['Says what it does in a line', 'Loads in a second'] },
      { k: 'customers', id: 'OF-65', name: 'First 20 customers', x: COL[2], y: 150, deps: ['billing', 'landing'], checks: ['20 freelancers paying', 'Churn under 5%'] },
    ],
    learned: [
      { from: 'app', g: 'soul', t: 'For people who hate accounting' },
      { from: 'app', g: 'taste', t: 'One screen per job' },
      { from: 'app', g: 'repo', t: 'Invoices live in one table' },
    ],
    q: {
      stage: 'landing', line: 0, id: 'OF-68',
      title: 'Free trial or a live demo?',
      choices: [{ label: 'Live demo, no sign-up', detail: 'Try it before giving an email' }, { label: '14-day trial', detail: 'Sign up first, then use it' }],
      sug: 0, why: [0, 1],
      answers: [{ g: 'taste', t: 'No sign-up wall' }, { g: 'workflow', t: 'Trials over demos' }],
    },
    fail: { stage: 'billing', line: 1, file: 'Write the refund policy page' },
    next: { id: 'OF-74', title: 'Tally reminds clients of late invoices', lines: ['A reminder goes out after 7 days', 'Paid invoices stop the reminders'] },
    other: 'growth', hours: 148, asks: 3,
  },

  growth: {
    key: 'growth', chip: 'Win customers', lane: 'Studio', id: 'OF-81',
    pitch: 'Ten sales calls a month, no cold emails by me.',
    goal: 'Get my design studio ten sales calls a month, without me writing a single cold email.',
    lines: ['200 companies that fit, each with a name', 'Emails go out without you', 'Ten calls a month, two months running'],
    stages: [
      { k: 'reach', id: 'OF-82', name: 'Who to reach', x: COL[0], y: 20, deps: [], checks: ['200 companies that fit', 'A named person at each'] },
      { k: 'offer', id: 'OF-83', name: 'The offer', x: COL[0], y: 280, deps: [], checks: ['One page, one promise', 'Three case studies written'] },
      { k: 'outreach', id: 'OF-84', name: 'Outreach', x: COL[1], y: 150, deps: ['reach', 'offer'], checks: ['Emails sound like me', 'Sent from a warm inbox'] },
      { k: 'replies', id: 'OF-85', name: 'Replies', x: COL[2], y: 150, deps: ['outreach'], checks: ['Every reply answered in a day', 'Calls land on my calendar'] },
    ],
    learned: [
      { from: 'reach', g: 'soul', t: 'Only clients we would enjoy' },
      { from: 'offer', g: 'taste', t: 'Never compete on price' },
      { from: 'offer', g: 'taste', t: 'Short, plain emails' },
    ],
    q: {
      stage: 'replies', line: 0, id: 'OF-88',
      title: 'A reply asks for a discount. Offer one?',
      choices: [{ label: 'No, offer a smaller first project', detail: 'Keep the price, lower the risk' }, { label: '10% off', detail: 'Win this one now' }],
      sug: 0, why: [1, 0],
      answers: [{ g: 'workflow', t: 'Smaller first projects, not discounts' }, { g: 'workflow', t: 'Small discounts are fine' }],
    },
    fail: { stage: 'outreach', line: 1, file: 'Warm up the sending domain' },
    next: { id: 'OF-93', title: 'Ten calls a month, every month', lines: ['10 calls booked each month', 'Every call has notes'] },
    other: 'climb', hours: 96, asks: 3,
  },
};

export const ORDER = ['climb', 'app', 'growth'];

// A goal the person wrote: which sample to play after their own card, by a few plain words.
export function sampleFor(text = '') {
  const t = text.toLowerCase();
  if (/\b(app|saas|pay|paying|subscri|invoice|product|users?)\b/.test(t)) return 'app';
  if (/\b(customers?|clients?|sales|calls?|leads?|studio|agency|market)/.test(t)) return 'growth';
  return 'climb';
}
