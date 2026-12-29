// A built-in demo engine. With ?demo in the page address, the page calls installDemo() before its first read.
// It replaces fetch for /api/ paths and answers from data held in memory. No network is used.
// All times are relative to the moment installDemo runs, so the demo always looks current.

import { currentFetch, useFetch } from './core/api.js';
import { NOTES_FEED } from './fixtures/notes/feed.js';
import { bigBoard } from './fixtures/big-board.js';

const MIN = 6e4, HOUR = 36e5, DAY = 864e5;

// installDemo() answers every /api route from memory. installDemo({ mix: true }) keeps the real engine and adds
// the sample outcomes on top: sample tickets and runs join the real lists (tagged source 'sample'), sample ids
// are answered here, and routes the engine does not have yet (lessons, integrations, metrics, planner) fall back here.
export function installDemo({ mix = false } = {}) {
  const now = Date.now();
  const ago = (ms) => now - ms;
  const realFetch = currentFetch();

  // ---- Tickets --------------------------------------------------------------------------------------------
  const tickets = new Map();
  const entries = new Map();   // ticket id -> [entry]
  const seenKeys = new Set();
  let entryCount = 0;

  const add = (t) => {
    const full = { id: t.id, source: 'demo', outcome: t.outcome ?? null, title: t.title ?? t.id, body: t.body ?? '', repo: t.repo ?? null,
      parent: t.parent ?? null, blockers: t.blockers ?? [], rank: t.rank ?? 50, stage: t.stage ?? 'new', lane: t.lane ?? null,
      job: t.job ?? 'build', updated: t.updated ?? ago(HOUR), ...(t.lines ? { lines: t.lines } : {}) };
    tickets.set(full.id, full);
    return full;
  };
  const blobs = new Map(); // the stored files the demo's questions carry, by hash
  const entry = (ticket, kind, body, at, round = null, source = 'engine') => {
    const list = entries.get(ticket) ?? [];
    list.push({ ticket, kind, body, round, at, source, n: ++entryCount });
    entries.set(ticket, list);
  };
  const clean = (e) => { const { n, ...rest } = e; return rest; };

  const doneBody = (head, lines, extra = '') => `${extra}${head}\n${lines.map(([met, text, v]) => `- [${met ? 'x' : ' '}] ${text}${v ? ` (now ${v})` : ''}`).join('\n')}\n`;

  // Outcome OF-40: an endless runner
  add({ id: 'OF-40', title: 'An endless runner for the offline page', stage: 'running', job: 'outcome', rank: 80, repo: 'runner-game', updated: ago(14 * MIN),
    body: doneBody('Done when', [
      [true, 'Plays with no network'],
      [true, 'Jump and duck work by touch and by keyboard'],
      [false, 'Holds 60 fps on a 2019 phone for 5 minutes', '54 fps'],
      [false, 'The high score survives a reload and a restart'],
    ]) });
  const kid = (o) => add({ outcome: 'OF-40', parent: 'OF-40', repo: 'runner-game', lane: 'main', ...o });
  kid({ id: 'OF-41', title: 'Design: day and night look', body: 'Before and after:\n\n![before](data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox%3D%270%200%20120%2060%27%3E%3Crect%20width%3D%27120%27%20height%3D%2760%27%20fill%3D%27%232B2B2D%27%2F%3E%3Crect%20x%3D%2744%27%20y%3D%276%27%20width%3D%2732%27%20height%3D%2748%27%20rx%3D%274%27%20fill%3D%27%231A1A1B%27%2F%3E%3Crect%20x%3D%2748%27%20y%3D%2712%27%20width%3D%2724%27%20height%3D%274%27%20rx%3D%271%27%20fill%3D%27%238E8E8E%27%2F%3E%3Crect%20x%3D%2748%27%20y%3D%2720%27%20width%3D%2724%27%20height%3D%2714%27%20rx%3D%272%27%20fill%3D%27%23333335%27%2F%3E%3Crect%20x%3D%2748%27%20y%3D%2742%27%20width%3D%2724%27%20height%3D%277%27%20rx%3D%272%27%20fill%3D%27%235A5A5C%27%2F%3E%3C%2Fsvg%3E)\n![after](data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox%3D%270%200%20120%2060%27%3E%3Crect%20width%3D%27120%27%20height%3D%2760%27%20fill%3D%27%2334463A%27%2F%3E%3Crect%20x%3D%2744%27%20y%3D%276%27%20width%3D%2732%27%20height%3D%2748%27%20rx%3D%274%27%20fill%3D%27%231A1A1B%27%2F%3E%3Crect%20x%3D%2748%27%20y%3D%2712%27%20width%3D%2724%27%20height%3D%274%27%20rx%3D%271%27%20fill%3D%27%238E8E8E%27%2F%3E%3Crect%20x%3D%2748%27%20y%3D%2720%27%20width%3D%2724%27%20height%3D%2714%27%20rx%3D%272%27%20fill%3D%27%23333335%27%2F%3E%3Crect%20x%3D%2748%27%20y%3D%2742%27%20width%3D%2724%27%20height%3D%277%27%20rx%3D%272%27%20fill%3D%27%2378B778%27%2F%3E%3C%2Fsvg%3E)', stage: 'done', rank: 80, updated: ago(46 * HOUR) });
  kid({ id: 'OF-42', title: 'Jump and duck physics', stage: 'done', rank: 79, updated: ago(43 * HOUR) });
  kid({ id: 'OF-43', title: 'Obstacles that speed up', stage: 'done', rank: 78, blockers: ['OF-41'], updated: ago(37 * HOUR) });
  kid({ id: 'OF-44', title: 'Saved high score', stage: 'done', rank: 77, blockers: ['OF-42', 'OF-41'], updated: ago(27 * HOUR) });
  kid({ id: 'OF-45', title: 'Sound effects', body: 'Draft: https://github.com/example/runner-game/pull/231\n\n- [x] Jump sound\n- [x] Hit sound\n- [ ] Mute button\n- [ ] Sound starts on the first tap', stage: 'running', rank: 76, blockers: ['OF-43'], updated: ago(14 * MIN) });
  kid({ id: 'OF-46', title: 'High score board', body: 'Two ways pass the checks; the simple one has no shared board.\n\nKeep scores on the device now and add a board later?', stage: 'waiting', rank: 75, blockers: ['OF-44'], updated: ago(3 * HOUR) });
  // Marked in progress on the tracker with no run: its pull request conflicted and it waits to build again (a waiting cell, never a running one).
  kid({ id: 'OF-48', title: 'Touch hint on the first run', stage: 'running', rank: 73, updated: ago(35 * MIN) });
  kid({ id: 'OF-47', title: 'Hand-over: Publish the game', body: 'A person signs in to the host and presses Publish.', stage: 'ready', rank: 74, blockers: ['OF-46'], updated: ago(5 * HOUR) });

  // Outcome OF-60: a habit tracker with a widget
  add({ id: 'OF-60', title: 'A habit tracker on iPhone with a home-screen widget', stage: 'running', job: 'outcome', rank: 70, repo: 'habit-app', updated: ago(2 * HOUR),
    body: doneBody('Done when', [[false, 'Opens from a cold start in under 1 second on an iPhone 12', '1.4 s']]) });
  const k60 = (o) => add({ outcome: 'OF-60', parent: 'OF-60', repo: 'habit-app', lane: 'main', ...o });
  k60({ id: 'OF-61', title: 'Build the habit list and check-in screen', stage: 'done', rank: 70, updated: ago(17 * HOUR) });
  k60({ id: 'OF-62', title: 'Choose the widget design', stage: 'waiting', rank: 69, blockers: ['OF-61'], updated: ago(2 * HOUR) });
  k60({ id: 'OF-63', title: 'Build the widget', stage: 'ready', rank: 68, blockers: ['OF-62'], updated: ago(17 * HOUR) });
  k60({ id: 'OF-64', title: 'Sync check-ins between app and widget', stage: 'new', rank: 67, blockers: ['OF-63'], updated: ago(17 * HOUR) });
  k60({ id: 'OF-65', title: 'Add streak reminders', stage: 'new', rank: 66, blockers: ['OF-64'], updated: ago(17 * HOUR) });
  k60({ id: 'OF-66', title: 'Use it for a week and check the numbers', stage: 'new', rank: 65, blockers: ['OF-65'], updated: ago(17 * HOUR) });

  // Outcome OF-50: a fast personal site
  add({ id: 'OF-50', title: 'A personal site that loads in under a second', stage: 'running', job: 'outcome', rank: 60, repo: 'site', blockers: ['OF-60'], updated: ago(25 * MIN),
    body: doneBody('Done when', [[true, 'The first load is under 150 KB'], [false, 'The first load stays under 1 second for 7 days', '1.6 s']]),
    // The engine's line records: the first met, the second at wait with its next look, value, method and date.
    lines: [{ line: 1, text: 'The first load is under 150 KB', state: 'met', value: '138 KB', due: ago(-12 * DAY) },
      { line: 2, text: 'The first load stays under 1 second for 7 days', state: 'wait', value: '1.6 s', method: 'Median first load of 20 cold runs on a throttled 4G profile', next: ago(-3 * HOUR), due: ago(-5 * DAY) }] });
  const k50 = (o) => add({ outcome: 'OF-50', parent: 'OF-50', repo: 'site', lane: 'main', ...o });
  k50({ id: 'OF-51', title: 'Find what slows the first load', stage: 'done', rank: 60, updated: ago(25 * HOUR) });
  k50({ id: 'OF-52', title: 'Shrink and convert the images', stage: 'done', rank: 59, blockers: ['OF-51'], updated: ago(19 * HOUR) });
  k50({ id: 'OF-53', title: 'Cache the fonts and styles', stage: 'waiting', rank: 58, blockers: ['OF-52'], updated: ago(40 * MIN) });
  k50({ id: 'OF-54', title: 'Trim the scripts', stage: 'running', rank: 57, blockers: ['OF-52'], updated: ago(20 * MIN) });
  k50({ id: 'OF-55', title: 'Add a speed check to the build', stage: 'ready', rank: 56, updated: ago(19 * HOUR) });

  // Outcome OF-80: a recipe app with a shopping list
  add({ id: 'OF-80', title: 'A recipe app that builds a shopping list', stage: 'running', job: 'outcome', rank: 55, repo: 'recipes', updated: ago(40 * MIN),
    body: doneBody('Done when', [[false, 'Adding a recipe to the week adds its items to the list'], [false, 'Two recipes with the same item show one line with the total']]) });
  const k80 = (o) => add({ outcome: 'OF-80', parent: 'OF-80', repo: 'recipes', lane: 'bulk', ...o });
  k80({ id: 'OF-81', title: 'Choose how a recipe is stored', stage: 'done', rank: 55, updated: ago(7 * HOUR) });
  k80({ id: 'OF-82', title: 'Merge the same item across recipes', stage: 'running', rank: 54, blockers: ['OF-81'], updated: ago(40 * MIN) });
  k80({ id: 'OF-83', title: 'Add the shopping list screen', stage: 'ready', rank: 53, blockers: ['OF-82'], updated: ago(7 * HOUR) });
  k80({ id: 'OF-84', title: 'Plan a full week of meals', stage: 'new', rank: 52, blockers: ['OF-83'], updated: ago(7 * HOUR) });

  // Outcome OF-70: a pixel art editor
  add({ id: 'OF-70', title: 'A pixel art editor that saves drawings online', stage: 'running', job: 'outcome', rank: 50, repo: 'pixel-editor', updated: ago(6 * HOUR),
    body: doneBody('Done when', [[false, 'A drawing saved on one device opens on another'], [false, 'A 64 by 64 drawing saves in under 2 seconds']]) });
  const k70 = (o) => add({ outcome: 'OF-70', parent: 'OF-70', repo: 'pixel-editor', lane: 'bulk', ...o });
  k70({ id: 'OF-71', title: 'Design the canvas and palette', stage: 'done', rank: 50, updated: ago(12 * HOUR) });
  k70({ id: 'OF-72', title: 'Draw, erase and fill tools', stage: 'done', rank: 49, blockers: ['OF-71'], updated: ago(9 * HOUR) });
  for (const [i, title] of [[73, 'Undo and redo'], [74, 'Save a drawing to an account'], [75, 'Open saved drawings on another device'], [76, 'Share a drawing by link'], [77, 'Export a drawing as a PNG'], [78, 'Test with a 64 by 64 canvas']]) {
    k70({ id: `OF-${i}`, title, stage: 'new', rank: 48 - (i - 73), blockers: ['OF-82', ...(i > 73 ? [`OF-${i - 1}`] : [])], updated: ago(9 * HOUR) });
  }

  // Ongoing OF-25: store reviews
  add({ id: 'OF-25', title: 'Store reviews get a reply', stage: 'running', job: 'ongoing', rank: 40, repo: 'habit-app', updated: ago(30 * MIN),
    body: 'Ongoing: yes\n' + doneBody('Kept true when', [[true, 'Every new review has a reply within a day', '98%'], [true, 'Each reply answers what the review says', '97%']]) });
  add({ id: 'OF-26', title: 'Check 3 replies the draft is unsure about', outcome: 'OF-25', parent: 'OF-25', repo: 'habit-app', lane: 'research', job: 'review', stage: 'waiting', rank: 40, updated: ago(90 * MIN) });

  // Ongoing OF-20: bug reports
  add({ id: 'OF-20', title: 'Bug reports get a reproduction', stage: 'running', job: 'ongoing', rank: 30, repo: 'runner-game', updated: ago(10 * MIN),
    body: 'Ongoing: yes\n' + doneBody('Kept true when', [[true, 'Every new report has steps to reproduce within an hour', '99%'], [true, 'No report waits for a reply more than a day', '100%']]) });
  add({ id: 'OF-21', title: 'Reproduce the newest bug reports', outcome: 'OF-20', parent: 'OF-20', repo: 'runner-game', lane: 'research', job: 'sort', stage: 'running', rank: 30, updated: ago(10 * MIN) });

  // Reached OF-90: a chess game
  add({ id: 'OF-90', title: 'A chess game that plays against you', stage: 'done', job: 'outcome', rank: 20, repo: 'chess', updated: ago(2 * HOUR),
    body: doneBody('Done when', [[true, 'It plays only legal moves in 1,000 test games'], [true, 'It beats a random mover 50 games in a row']]) });
  const k90 = (o) => add({ outcome: 'OF-90', parent: 'OF-90', repo: 'chess', lane: 'bulk', stage: 'done', ...o });
  k90({ id: 'OF-91', title: 'Check every rule with test positions', rank: 20, updated: ago(6 * HOUR) });
  k90({ id: 'OF-92', title: 'Play 1,000 games against a random mover', rank: 19, blockers: ['OF-91'], updated: ago(4 * HOUR) });
  k90({ id: 'OF-93', title: 'Run the game check on every build', rank: 18, blockers: ['OF-92'], updated: ago(2 * HOUR) });

  // Stopped OF-95: cancelled on the tracker after its first ticket, so its pane shows the short report
  add({ id: 'OF-95', title: 'A weather widget for the lock screen', stage: 'stopped', job: 'outcome', rank: 15, repo: 'weather', updated: ago(30 * HOUR),
    body: doneBody('Done when', [[false, 'Shows the next hour of rain on the lock screen']]) }).intent = 'cancelled';
  add({ id: 'OF-96', title: 'Read the hourly forecast', outcome: 'OF-95', parent: 'OF-95', repo: 'weather', lane: 'bulk', stage: 'done', rank: 15, updated: ago(32 * HOUR) });

  // ---- Runs -----------------------------------------------------------------------------------------------
  const runs = [];
  const run = (ticket, lane, startHoursAgo, mins, state = 'done') => {
    const started = ago(startHoursAgo * HOUR);
    runs.push({ id: `run-${runs.length + 1}`, ticket, lane, state, started, ended: state === 'running' ? null : started + mins * MIN });
  };
  run('OF-41', 'main', 47.5, 31); run('OF-42', 'main', 44, 38); run('OF-43', 'main', 38, 33);
  run('OF-44', 'main', 31, 12, 'failed'); run('OF-44', 'main', 28, 41);
  run('OF-51', 'main', 26, 29); run('OF-61', 'main', 18, 36); run('OF-52', 'main', 20, 34);
  run('OF-71', 'bulk', 13, 44); run('OF-81', 'bulk', 7.6, 32); run('OF-91', 'bulk', 6.5, 35);
  run('OF-93', 'bulk', 2.6, 30);
  run('OF-45', 'main', 14 / 60, 0, 'running'); run('OF-54', 'main', 20 / 60, 0, 'running');
  run('OF-82', 'bulk', 40 / 60, 0, 'running'); run('OF-21', 'research', 10 / 60, 0, 'running');
  const doneRuns = runs.filter((r) => r.state === 'done');
  const avgMs = Math.round(doneRuns.reduce((a, r) => a + (r.ended - r.started), 0) / doneRuns.length);
  const runLane = (t) => runs.find((r) => r.ticket === t && r.state === 'running');
  for (const r of runs) if (r.state === 'running') { const t = tickets.get(r.ticket); if (t) t.lane = r.lane; }

  // ---- Entries --------------------------------------------------------------------------------------------
  const stageEntry = (id, stage, at) => entry(id, 'stage', { stage, text: `${id} moved to ${stage}` }, at);
  const proof = (id, text, at) => entry(id, 'proof', { text }, at);
  for (const r of runs) {
    stageEntry(r.ticket, 'running', r.started + 20 * 1000);
    if (r.state === 'done') stageEntry(r.ticket, 'done', r.ended);
    if (r.state === 'failed') entry(r.ticket, 'note', { text: 'The run stopped: the saved score test timed out. Retried.' }, r.ended);
  }
  proof('OF-41', 'Merged pull request #212: Day and night sprites and palette.', ago(46 * HOUR));
  proof('OF-42', 'Merged pull request #215: Jump and duck physics, tuned at 60 fps.', ago(43 * HOUR));
  proof('OF-43', 'Merged pull request #219: Obstacles that speed up every 500 points.', ago(37 * HOUR));
  proof('OF-44', 'Merged pull request #224: High score saved on the device, with a retry when storage is full.', ago(27 * HOUR));
  proof('OF-51', 'Merged pull request #88: Load report, the 20 heaviest files.', ago(25 * HOUR));
  proof('OF-52', 'Merged pull request #91: Smaller images; the first load fell from 2.4 s to 1.6 s.', ago(19 * HOUR));
  proof('OF-61', 'Merged pull request #41: Habit list and check-in screen.', ago(17 * HOUR));
  proof('OF-71', 'Merged pull request #130: Canvas, palette and zoom, behind a flag.', ago(12 * HOUR));
  proof('OF-81', 'Merged pull request #57: One recipe format for all saved recipes.', ago(7 * HOUR));
  proof('OF-93', 'Merged pull request #17: Game check on every build, with an alert on failure.', ago(2 * HOUR));
  entry('OF-45', 'finding', { text: 'Phones stay silent until the first tap. This moved OF-45 ahead of OF-47.' }, ago(2 * HOUR));
  entry('OF-45', 'plan', { text: 'Start the sound on the first tap, add a mute button that is remembered, and keep all sounds under 30 KB.' }, ago(40 * MIN));
  entry('OF-52', 'finding', { text: 'Most of the weight is four photos at full size. Smaller copies fix the top three.' }, ago(21 * HOUR));
  entry('OF-71', 'finding', { text: 'Old drawings with no palette are all from the first week. They open with the default palette.' }, ago(13 * HOUR));
  entry('OF-21', 'note', { text: 'Reproduced 12 bug reports so far today.' }, ago(30 * MIN));

  // OF-46: two rounds of questions; round 1 has drawn options, round 2 only words
  const pauseMock = (c) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 180"><rect width="240" height="180" fill="#ece9e4"/><rect x="60" y="50" width="30" height="80" rx="4" fill="${c}"/><rect x="150" y="50" width="30" height="80" rx="4" fill="${c}"/></svg>`)}`;
  entry('OF-46', 'question', { text: 'Should the game pause when the tab loses focus?', choices: [
    { key: 'A', label: 'Always', detail: 'Pause on every blur.', image: pauseMock('#f08a3c') },
    { key: 'B', label: 'Only on phones', detail: 'Pause on small screens only.', image: pauseMock('#3b3a38') },
    { key: 'C', label: 'Never', detail: 'Keep running.', image: pauseMock('#b9b4ab') },
  ], suggestion: 'B' }, ago(9 * HOUR), 1);
  entry('OF-46', 'answer', { text: 'Only on phones.' }, ago(8 * HOUR), 1, 'ui');
  entry('OF-46', 'question', {
    text: 'Where should the high scores live?',
    body: 'The game keeps a high score after each round. Where it lives decides whether friends can compare scores, and how long the work takes. A board online needs a server to run and to keep safe; a score on the device needs none.',
    choices: [
      { key: 'A', label: 'On the device only', detail: 'Scores stay in the browser. No server.', pros: ['Works with the network off', 'Ships in about 1 day'], cons: ['No board to compare scores'] },
      { key: 'B', label: 'An online board', detail: 'Scores go to a server and show a top ten.', pros: ['Friends can compare scores', 'One board for every device'], cons: ['Needs a server', 'Ships in about 6 days', 'Scores can be faked'] },
      { key: 'C', label: 'Device first, sync when online', detail: 'Save on the device, then send to a board when the network is back.', pros: ['Works offline and online'], cons: ['Two systems to keep', 'Ships in about 8 days'] },
    ],
    suggestion: 'A',
  }, ago(3 * HOUR), 2);

  // OF-62: a design choice with test results and pictures
  const mock = (hero) => {
    const band = hero ? `<rect x="24" y="40" width="192" height="${hero}" rx="4" fill="#f08a3c"/>` : '';
    const y = 40 + (hero ? hero + 14 : 0);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 180"><rect width="240" height="180" fill="#ece9e4"/><rect x="12" y="10" width="216" height="160" rx="8" fill="#ffffff" stroke="#d8d4cd"/><rect x="24" y="20" width="60" height="8" rx="3" fill="#b9b4ab"/>${band}<rect x="24" y="${y}" width="170" height="6" rx="3" fill="#d4d0c9"/><rect x="24" y="${y + 14}" width="140" height="6" rx="3" fill="#d4d0c9"/><rect x="24" y="${y + 32}" width="70" height="16" rx="8" fill="#3b3a38"/></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  };
  // The same widget on the whole home screen, a 16:9 screenshot.
  const screen = (hero) => {
    const tile = (x, y) => `<rect x="${x}" y="${y}" width="120" height="120" rx="22" fill="#ffffff" opacity=".22"/>`;
    const band = hero ? `<rect x="520" y="150" width="560" height="${hero * 2}" rx="10" fill="#f08a3c"/>` : '<g fill="#f08a3c">' + [0, 1, 2, 3, 4, 5, 6].map(i => `<circle cx="${560 + i * 80}" cy="230" r="22" opacity="${i < 5 ? 1 : 0.3}"/>`).join('') + '</g>';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="#2b3a55"/>${[160, 1240].flatMap(x => [140, 320, 500].map(y => tile(x, y))).join('')}<rect x="480" y="100" width="640" height="420" rx="36" fill="#ffffff"/><rect x="520" y="124" width="140" height="14" rx="6" fill="#b9b4ab"/>${band}<rect x="520" y="${hero ? 300 : 290}" width="400" height="14" rx="6" fill="#d4d0c9"/><rect x="520" y="440" width="160" height="40" rx="20" fill="#3b3a38"/><rect x="560" y="720" width="480" height="96" rx="30" fill="#ffffff" opacity=".18"/></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  };
  entry('OF-62', 'question', {
    text: 'Which home-screen widget design ships?',
    context: 'The build made three widgets and tried each on three iPhone sizes. The small size is tight: the week row in C does not fit and clips on the smallest phone.',
    choices: [
      { key: 'A', label: 'Big streak number', detail: 'A large number with a flame and one tap to check in.', pros: ['Easiest to read at a glance', 'Room for a long habit name'], cons: ['Takes a day to finish'], images: [{ src: screen(64), label: 'Home screen' }, { src: mock(64), label: 'Small size' }] },
      { key: 'B', label: 'Week dots', detail: 'Seven dots for the week, no number.', pros: ['Shows the whole week', 'Half a day to finish'], cons: ['Hard to read in the small size'], images: [{ src: screen(0), label: 'Home screen' }, { src: mock(0), label: 'Small size' }] },
      { key: 'C', label: 'Ring and list', detail: 'A progress ring and the top three habits.', pros: ['Shows several habits'], cons: ['Clips on the smallest phone', 'Two taps to check in'], image: mock(30) },
    ],
    suggestion: 'A',
    tests: [
      { name: 'Check-ins done from the widget', note: '60 test taps', values: { A: '96%', B: '88%', C: '91%' }, best: 'A' },
      { name: 'Fits all three iPhone sizes', note: '9 screenshots', values: { A: '3 of 3', B: '3 of 3', C: '2 of 3 · clips on the smallest' }, bad: 'C' },
      { name: 'Battery use per day', note: 'one week on a test phone', values: { A: '0.8%', B: '0.5%', C: '0.9%' }, best: 'B' },
      { name: 'Work left to ship', values: { A: '1 day', B: 'half a day', C: '1 day' } },
    ],
  }, ago(2 * HOUR), 1);

  // OF-53: a plan sent back once and asked again as v2, with its build notes (the engine versions each plan file).
  const PLAN = 'cache-plan.md', md = { type: 'text/markdown', title: 'How the site caches fonts and styles' };
  const v1 = { ...md, hash: '1c'.repeat(32), name: PLAN, version: 1, date: '2026-12-09', change: 'First version' };
  const v2 = { ...md, hash: '2c'.repeat(32), name: PLAN, version: 2, date: '2026-12-10', change: 'Fonts stay on our own server; the styles cache for a week' };
  const notes = { hash: '3c'.repeat(32), name: 'cache-plan.build-notes.md', type: 'text/markdown', title: 'Build notes', notes: true, plan: PLAN, version: 2, date: '2026-12-10' };
  blobs.set(v1.hash, '# How the site caches fonts and styles\n\nLoad the fonts from a font service and cache the styles for a day.\n');
  blobs.set(v2.hash, '# How the site caches fonts and styles\n\nServe the fonts from our own server, cached for a year by file name. Cache the styles for a week.\n');
  blobs.set(notes.hash, '# Build notes\n\nThe font files get a hash in their names, so a new font never reads an old cache.\n');
  entry('OF-53', 'question', { text: `Build the cache plan? (${PLAN} v1)`, choices: [`Build it (${PLAN} v1)`, 'Revise it'], suggestion: `Build it (${PLAN} v1)`, attachments: [v1] }, ago(26 * HOUR), 1);
  entry('OF-53', 'answer', { choice: 'Revise it', text: 'Keep the fonts on our own server.' }, ago(25 * HOUR), 1, 'app');
  entry('OF-53', 'question', { text: `Build the cache plan? (${PLAN} v2)`, choices: [`Build it (${PLAN} v2)`, 'Revise it'], suggestion: `Build it (${PLAN} v2)`, attachments: [v2, notes] }, ago(40 * MIN), 2);

  // OF-61: a question that carries media of every kind (pictures with and without a size, a before and after pair, a video, a page, a document, a file).
  add({ id: 'OF-61', title: 'Pick the new habit card', outcome: 'OF-25', parent: 'OF-25', repo: 'habit-app', lane: 'design', job: 'design', stage: 'waiting', rank: 41, updated: ago(20 * MIN) });
  const h = (n) => String(n).repeat(64).slice(0, 64), pic = (n, name, w, hh) => ({ hash: h(n), name, type: 'image/png', ...(w ? { width: w, height: hh } : {}) });
  entry('OF-61', 'question', { text: 'Which card should the habit list use?', context: 'Both cards are drawn from the real list. Pick the one that reads best at a glance.',
    choices: [{ key: 'A', label: 'Big streak number', detail: 'A large number with a flame.', images: [{ src: h(1), label: 'List', width: 600, height: 400 }, { src: h(2), label: 'Detail' }] }, { key: 'B', label: 'Week dots', detail: 'Seven dots, no number.', images: [{ src: h(3), label: 'List', width: 600, height: 400 }] }], suggestion: 'A',
    attachments: [pic(4, 'list-before.png', 800, 500), pic(5, 'list-after.png', 800, 500), pic(6, 'phone-1.png', 390, 844), pic(7, 'phone-2.png'), { hash: h(8), name: 'walkthrough.mp4', type: 'video/mp4', width: 1280, height: 720 }, { hash: h(9), name: 'notes.csv', type: 'text/csv' }, { hash: h(10), name: 'card-spec.md', type: 'text/markdown', title: 'Card spec' }],
    page: { url: 'https://example.com/card', title: 'Open the live card', entry: { name: 'index.html', hash: h(11) } } }, ago(20 * MIN), 1);

  blobs.set(h(9), 'day,streak\n1,3\n2,4\n'); blobs.set(h(10), '# Card spec\n\nA streak number, a flame and a week of dots.\n'); blobs.set(h(11), '<p>The live card</p>'); blobs.set(h(17), 'tone,count\nwarm,4\n');
  // OF-62: the same kinds from an engine that sends no width and height: every box falls back to 3:2.
  add({ id: 'OF-62', title: 'Pick the reminder wording', outcome: 'OF-25', parent: 'OF-25', repo: 'habit-app', lane: 'design', job: 'design', stage: 'waiting', rank: 42, updated: ago(25 * MIN) });
  entry('OF-62', 'question', { text: 'Which reminder should the app send?', context: 'An older engine sent these without a size.', choices: [{ key: 'A', label: 'Short', detail: 'One line.', images: [{ src: h(12), label: 'Short' }] }, { key: 'B', label: 'Warm', detail: 'Two lines.', images: [{ src: h(13), label: 'Warm' }] }], suggestion: 'A',
    attachments: [{ hash: h(14), name: 'reminder-1.png', type: 'image/png' }, { hash: h(15), name: 'reminder-2.png', type: 'image/png' }, { hash: h(16), name: 'tour.mp4', type: 'video/mp4' }, { hash: h(17), name: 'tone.csv', type: 'text/csv' }] }, ago(25 * MIN), 1);

  // OF-26: replies to check
  entry('OF-26', 'question', { text: 'Check 3 replies the draft is unsure about', context: 'Three store reviews could be read two ways, so the draft reply may miss the point. Open each one and say which reading is right.',
    choices: ['The draft reply is right', 'The review asks for something else', 'Neither: check it by hand'], suggestion: 'B' }, ago(90 * MIN), 1);

  // ---- Metrics --------------------------------------------------------------------------------------------
  const wiggle = (i) => Math.sin(i * 2.1) * 0.5;
  const conv = Array.from({ length: 14 }, (_, i) => ({ at: ago((13 - i) * DAY), v: +(41 + i + wiggle(i)).toFixed(1) }));
  const pace = (conv.at(-1).v - conv[0].v) / 13; // frames per second gained per day
  const left = pace > 0 ? Math.max(0, (60 - conv.at(-1).v) / pace) : 0;
  const hit = new Date(now + left * DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const terms = Array.from({ length: 30 }, (_, i) => ({ at: ago((29 - i) * DAY), v: +(93 + (4 * i) / 29 + Math.sin(i * 1.7) * 0.4).toFixed(1) }));
  const metrics = {
    'OF-40': [{ line: 2, unit: ' fps', target: 60, series: conv, tip: `at this pace, 60 fps around ${hit}` }],
    'OF-25': [{ line: 1, unit: '%', target: 97, series: terms, tip: '2 of 60 replies missed the point' }],
  };

  // ---- Done reports (GET /api/reports/:outcome), in the engine's schemas/report.json shape --------------------------------------
  // Each read stamps every measure with the time it was read, as the engine does when it reads them live.
  const iso = (ms) => new Date(ms).toISOString();
  const reports = {
    'OF-90': { outcome: 'OF-90', kind: 'full', at: iso(ago(2 * HOUR)), title: 'A chess game that plays against you', started: iso(ago(3 * DAY + 5 * HOUR)), ended: iso(ago(2 * HOUR)), buildingMs: 19 * HOUR,
      achieved: 'There was no game to play. Now a chess game plays against you in the browser: it plays only legal moves and beats a random mover every time.',
      missed: [{ text: 'The game has no difficulty setting. A ticket for it was filed, then cancelled.', line: 'beats-a-random' }],
      changed: { pullRequests: [{ repo: 'example/chess', number: 14, title: 'Check every rule with test positions' }], releases: [{ package: 'chess', version: '1.0.0', at: iso(ago(3 * HOUR)) }] },
      lines: [
        { line: 1, key: 'plays-only-legal', text: 'Plays only legal moves', detail: 'It plays only legal moves in 1,000 test games.', state: 'met', evidence: 'The 1,000-game check passes on every build.', repos: ['chess'],
          now: 'Every move is checked against the rules before it is played.\nCastling, en passant and promotion each have test positions.', changes: ['A rule check with 212 test positions.', 'A check that plays 1,000 games on every build.'] },
        { line: 2, key: 'beats-a-random', text: 'Beats a random mover', detail: 'It beats a random mover 50 games in a row.', state: 'met', evidence: '50 wins out of 50, read from the last build.', repos: ['chess'],
          now: 'It looks three moves ahead.', changes: ['A search that looks three moves ahead.'] },
      ],
      impact: [
        { group: 'How the game played', label: 'Games played in the checks', value: 1000, unit: 'games', source: { kind: 'runlog', ref: 'OF-90', metric: 'runs' } },
        { group: 'How the game played', label: 'Games won against a random mover', value: 100, unit: '%', source: { kind: 'runlog', ref: 'OF-90', metric: 'done' } },
        { group: 'How many people use it', label: 'Downloads from npm', value: 214, unit: 'downloads', source: { kind: 'npm', ref: 'chess' } },
        { group: 'How many people use it', label: 'GitHub stars', value: 9, unit: 'stars', source: { kind: 'github', ref: 'example/chess' } },
      ],
      constraints: [{ text: 'No game server', result: 'The game runs in the browser alone.' }, { text: 'Release with no wait', result: 'It released after its checks passed.' }],
      repos: [{ name: 'example/chess', what: 'New repository • 1.0.0 released' }, { name: 'example/chess-engine', what: 'Changed', private: true }],
      work: { ticketsDone: 3, filed: 1, fixes: 2, reviews: 4, cancelled: 1, outcomesFiled: 0 },
      timeline: [{ at: iso(ago(3 * DAY + 5 * HOUR)), text: 'Filed' }, { at: iso(ago(3 * DAY + 2 * HOUR)), text: 'Plan approved' }, { at: iso(ago(3 * DAY)), text: 'Building started' },
        { at: iso(ago(3 * HOUR)), text: 'Released 1.0.0' }, { at: iso(ago(150 * 60e3)), text: '1.0.0 made the default' }, { at: iso(ago(2 * HOUR)), text: 'Closed' }],
      fixes: [{ group: 'Factory', text: 'A build reads the test positions before it starts.' }, { group: 'Factory', text: 'A failed game check names the move that broke a rule.' }],
      learnings: [{ group: 'Workflow', text: 'Write the rule tests before the search.', where: 'In the factory runbooks', at: iso(ago(2 * DAY)), ref: 'Rule checks' }],
      plans: [{ text: 'Plan, version 1', at: iso(ago(3 * DAY)), ref: 'plan.md' }],
      answers: [{ group: 'How hard should it play?', text: 'just make it beat a random mover, we tune it later', at: iso(ago(2 * DAY)) }] },
    'OF-95': { outcome: 'OF-95', kind: 'short', at: iso(ago(30 * HOUR)), title: 'A weather widget for the lock screen', started: iso(ago(2 * DAY)), ended: iso(ago(30 * HOUR)),
      why: 'You cancelled it: the phone already shows the next hour of rain.', done: ['The hourly forecast is read and tested.'], left: ['The lock screen widget.', 'The release.'] },
  };
  const reportOf = (id) => { const r = reports[id]; return r && (r.impact ? { ...r, impact: r.impact.map((m) => ({ ...m, read: iso(Date.now()), stale: false })) } : r); };

  // ---- Statuses (GET and PUT /api/statuses) ----------------------------------------------------------------
  // A Linear team with two unstarted statuses and no "Todo": the Ready write fits both, so the page asks. Parked maps to nothing.
  const TEAM_STATES = [['Triage', 'triage'], ['Backlog', 'backlog'], ['Next', 'unstarted'], ['Up next', 'unstarted'], ['In Progress', 'started'], ['In Review', 'started'], ['Parked', 'paused'], ['Done', 'completed'], ['Canceled', 'canceled'], ['Duplicate', 'canceled']];
  const ST_IN = { triage: 'held', backlog: 'held', unstarted: 'open', started: 'open', completed: 'closed', canceled: 'cancelled' };
  const ST_OUT = { ready: 'Todo', running: 'In Progress', waiting: null, done: 'Done', stopped: 'Canceled' };
  const ST_TYPE = { todo: 'unstarted', inprogress: 'started', done: 'completed', canceled: 'canceled', backlog: 'backlog' };
  let stOwn = { in: {}, out: {} };
  const sk = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const stFits = (name) => { const same = TEAM_STATES.find(([n]) => sk(n) === sk(name)); return same ? [same[0]] : TEAM_STATES.filter(([n, t]) => t === ST_TYPE[sk(name)] && !/triage|block|review|wait|hold|pause/i.test(n)).map(([n]) => n); };
  const statusesBody = () => ({ tracker: 'linear',
    statuses: TEAM_STATES.map(([name, type]) => ({ name, type, team: 'ENG', means: stOwn.in[name] ?? ST_IN[type] ?? null, default: ST_IN[type] ?? null, own: name in stOwn.in })),
    writes: Object.keys(ST_OUT).map((stage) => { const status = stage in stOwn.out ? stOwn.out[stage] : ST_OUT[stage]; return { stage, status, default: ST_OUT[stage], own: stage in stOwn.out, fits: { ENG: status == null ? [] : stFits(status) } }; }) });

  // ---- Lanes, lessons, integrations -----------------------------------------------------------------------
  const laneDefs = [
    { id: 'main', min: 1, max: 3, rank: 50, mode: 'live', jobs: [], outcomes: [] },
    { id: 'bulk', min: 0, max: 2, rank: 30, mode: 'live', jobs: ['build', 'migrate'], outcomes: ['OF-70', 'OF-80'] },
    { id: 'research', min: 0, max: 1, rank: 20, mode: 'live', jobs: ['review', 'sort'], outcomes: [] },
  ];
  const lanes = () => laneDefs.map((l) => ({ ...l, running: runs.filter((r) => r.state === 'running' && r.lane === l.id).length }));

  const lessons = [
    { id: 'L-1', kind: 'values', target: 'How you decide', text: 'Ship every change to a test link first', source: 'OF-71', scope: 'pixel-editor', used: 14, state: 'active', since: ago(40 * DAY),
      quote: 'Anything people draw or save with goes to a test link before it goes live.',
      uses: [{ at: ago(12 * HOUR), text: 'OF-71 put the new canvas behind a flag.' }, { at: ago(6 * DAY), text: 'A save change went out to a test link first.' }, { at: ago(19 * DAY), text: 'A palette fix went out behind a flag.' }],
      effect: 'Broken releases went from 3 in October to 0 since.' },
    { id: 'L-2', kind: 'you', target: 'Notes about you', text: 'Say which numbers are real and which are guesses', source: 'OF-52', scope: 'all', used: 9, state: 'active', since: ago(33 * DAY),
      quote: 'Say which numbers you measured and which you worked out.',
      uses: [{ at: ago(19 * HOUR), text: 'OF-52 marked the 1.6 s figure as measured.' }, { at: ago(5 * DAY), text: 'A speed note split measured and estimated numbers.' }],
      effect: 'Fewer follow-up questions on speed notes.' },
    { id: 'L-3', kind: 'skill', target: 'Skill: game audio', text: 'Start sound on the first tap, never before', source: 'OF-45', scope: 'runner-game', used: 3, state: 'active', since: ago(9 * DAY),
      quote: 'Browsers block sound until the player taps. Start it on that tap.',
      uses: [{ at: ago(14 * MIN), text: 'OF-45 started the jump sound on the first tap.' }], effect: null },
    { id: 'L-4', kind: 'skill', target: 'Skill: app copy', text: 'Keep habit names the way the person typed them', source: 'OF-61', scope: 'habit-app', used: 6, state: 'active', since: ago(21 * DAY),
      quote: 'Use the words the person typed, not a fixed list of habits.',
      uses: [{ at: ago(17 * HOUR), text: 'OF-61 kept the typed habit names on the widget.' }], effect: 'No renamed habits reported since.' },
    { id: 'L-5', kind: 'operations', target: 'How work runs', text: 'Run a speed check before and after a speed fix', source: 'OF-52', scope: 'site', used: 4, state: 'active', since: ago(12 * DAY),
      quote: 'A speed fix needs a number before and a number after.',
      uses: [{ at: ago(19 * HOUR), text: 'OF-52 timed the first load before and after the smaller images.' }], effect: null },
    { id: 'L-6', kind: 'operations', target: 'How work runs', text: 'When a test times out once, retry with a longer wait before calling it failed', source: 'OF-44', scope: 'all', used: 0, state: 'proposed', since: ago(28 * HOUR),
      quote: 'The saved score test passed on the second try with a longer wait.', uses: [], effect: null },
    { id: 'L-7', kind: 'you', target: 'Notes about you', text: 'Ask about the feel before drawing any game art', source: 'OF-61', scope: 'art', used: 0, state: 'proposed', since: ago(17 * HOUR),
      quote: 'Three sprite sets were thrown away because the feel was wrong.', uses: [], effect: null },
    { id: 'L-8', kind: 'values', target: 'How you decide', text: 'Pick the option that can be undone when two are close', source: 'OF-46', scope: 'all', used: 0, state: 'proposed', since: ago(5 * HOUR),
      quote: 'Of the two, take the one we can roll back.' },
    { id: 'L-9', kind: 'skill', target: 'Skill: web speed', text: 'Shrink the images before adding a cache', source: 'OF-53', scope: 'site', used: 0, state: 'proposed', since: ago(3 * HOUR) },
    { id: 'L-10', kind: 'operations', target: 'How work runs', text: 'Hold a ticket when the GitHub rate limit is low instead of failing it', source: 'OF-44', scope: 'all', used: 2, state: 'dropped', since: ago(4 * DAY) },
  ];

  const integrations = [
    { id: 'trash-panda', name: 'trash-panda', logo: 'integrations/trash-panda.png', on: true, mode: 'preview',
      description: 'Keeps cleaning up after coding agents (finished repo copies, scratch folders, dependency and test folders) so long sessions do not run out of disk. It starts in preview and deletes only what it can prove is finished.',
      settings: [
        { key: 'mode', label: 'Mode', type: 'select', value: 'preview', options: [['preview', 'Preview'], ['clean', 'Clean']] },
        { key: 'floor_gb', label: 'Free-space floor', type: 'number', value: 20, min: 1, max: 500, unit: 'GB' },
        { key: 'every_min', label: 'Check every', type: 'number', value: 15, min: 1, max: 240, unit: 'min' },
      ],
      figures: [['9.4 GB', 'would be cleared'], ['23', 'work copies'], ['41 GB', 'free now']] },
    { id: 'poolshark', name: 'poolshark', on: false, installed: false, installable: true, command: 'npm install -g poolshark',
      description: "Spends API credit before it expires." },
    { id: 'claude-swap', name: 'claude-swap', logo: 'integrations/claude-swap.svg', on: true, mode: 'on',
      description: 'Switches Claude Code accounts before a rate limit.',
      settings: [
        { key: 'switch_at', label: 'Switch at usage', type: 'number', value: 85, min: 50, max: 100, unit: '%' },
        { key: 'accounts', label: 'Accounts', type: 'number', value: 4, readonly: true },
      ],
      figures: [['7', 'switches'], ['0', 'runs cut short'], ['85%', 'switch point']] },
    { id: 'mission-status', name: 'mission-status', logo: 'integrations/mission-status.png', on: false, mode: 'off',
      description: 'A live progress pane for Claude Code in the Claude desktop app.',
      settings: [{ key: 'show_runs', label: 'Show runs in the pane', type: 'select', value: 'true', options: [['true', 'On'], ['false', 'Off']] }],
      figures: [['0', 'panes open'], ['0', 'updates sent']] },
    { id: 'routing', name: 'Routing', logo: null, repo: null, on: true, mode: 'on',
      description: 'Picks the model and account for each job.',
      settings: [],
      figures: [['3', 'lanes'], ['86%', 'jobs on the cheapest model'], ['14', 'jobs moved up a model']] },
    { id: 'load-guard', name: 'Load guard', logo: null, repo: null, on: true, mode: 'on',
      description: 'Holds new runs when CPU or memory is busy.',
      settings: [{ key: 'cpu_limit', label: 'CPU limit per core', type: 'number', value: 80, min: 10, max: 100, unit: '%' }],
      figures: [['2', 'holds today'], ['11 min', 'longest hold'], ['0', 'runs lost']] },
  ];
  const config = { paused: false, slots: 6, companions: { agent: 'claude', logins: 'claude-swap', cleanup: 'trash-panda', resources: 'virama' } };
  // Tools by role: the defaults are recommended and well tested; the others are what an owner may already use.
  const roleDefs = [
    { role: 'agent', name: 'Agent', question: 'Which agent does the work?', tools: [
      { id: 'claude', name: 'Claude', recommended: true, installed: true, install: 'npm install -g @anthropic-ai/claude-code' },
      { id: 'codex', name: 'Codex', recommended: false, installed: false, install: 'npm install -g @openai/codex' }] },
    { role: 'logins', name: 'Logins', question: 'What do you use for pooling logins?', tools: [
      { id: 'poolshark', name: 'poolshark', recommended: true, installed: false, install: 'npm install -g poolshark' },
      { id: 'claude-swap', name: 'claude-swap', recommended: false, installed: true }] },
    { role: 'cleanup', name: 'Cleanup', question: 'What do you use for garbage cleaning?', tools: [
      { id: 'trash-panda', name: 'Trash Panda', recommended: true, installed: true, install: 'npm install -g trash-panda' },
      { id: 'none', name: 'Nothing', recommended: false, installed: true }] },
    { role: 'resources', name: 'Resources', question: 'What do you use for resource optimization?', tools: [
      { id: 'virama', name: 'virama', recommended: true, installed: true, install: 'npm install -g virama' },
      { id: 'load-guard', name: 'Load guard', recommended: false, installed: true }] },
  ];
  const roles = () => roleDefs.map((r) => ({ ...r, chosen: config.companions[r.role] ?? null,
    tools: r.tools.map((t) => ({ ...t, inUse: config.companions[r.role] === t.id })) }));
  const host = { cores: 10, memory: 32 * 1024 ** 3, load: 3.4, advice: { slots: 5, limit: 'memory' } };
  const setSettings = (i, patch) => { for (const s of i.settings ?? []) if (s.key in patch && !s.readonly) s.value = patch[s.key]; };

  // The lane model: rows are lanes (here by repository), each a graph of its outcomes. Outcomes carry lane and order.
  const laneCfg = {
    key: 'repo',
    lanes: [
      { id: 'games', values: ['runner-game', 'pixel-editor', 'chess'], slots: 2 },
      { id: 'apps', values: ['habit-app', 'recipes'], slots: 2 },
      { id: 'rest', values: [], slots: 1, catchAll: true },
    ],
    pools: [{ id: 'review', jobs: ['review', 'sort'], slots: 2 }],
  };
  const placed = { 'OF-40': ['games', 0], 'OF-90': ['games', 1], 'OF-70': ['games', 2], 'OF-60': ['apps', 0], 'OF-80': ['apps', 1], 'OF-50': ['rest', 0] };
  if (globalThis.location?.search && new URLSearchParams(globalThis.location.search).has('big')) Object.assign(placed, bigBoard(add, { ago, run })); // ?demo&big: a board as big as a real one
  for (const [id, [lane, order]] of Object.entries(placed)) Object.assign(tickets.get(id), { lane, order });
  const heads = () => [...tickets.values()].filter((t) => t.job === 'outcome' || [...tickets.values()].some((k) => k.parent === t.id));
  const laneBody = () => ({ key: laneCfg.key,
    lanes: laneCfg.lanes.map((l) => ({ ...l, used: runs.filter((r) => r.state === 'running' && heads().some((h) => h.lane === l.id && (h.id === r.ticket || tickets.get(r.ticket)?.parent === h.id))).length })),
    pools: laneCfg.pools.map((p) => ({ ...p, used: 0 })) });
  // PUT /api/lanes: one key kind for all lanes, no value in two lanes. A refusal carries its reason.
  const saveLanes = (b) => {
    if (!['repo', 'team'].includes(b?.key) || !Array.isArray(b.lanes)) return json({ error: 'key must be repo or team, and lanes a list' }, 400);
    const seen = new Map();
    for (const l of b.lanes) {
      if (!String(l.id ?? '').trim()) return json({ error: 'every lane needs an id' }, 400);
      if (b.lanes.filter((x) => x.id === l.id).length > 1) return json({ error: `lane ${l.id} appears twice` }, 400);
      if (!Number.isInteger(l.slots) || l.slots < 0) return json({ error: `lane ${l.id} needs a whole number of slots` }, 400);
      for (const v of l.values ?? []) { if (seen.has(v)) return json({ error: `${v} is in lane ${seen.get(v)} and lane ${l.id}` }, 400); seen.set(v, l.id); }
    }
    laneCfg.key = b.key; laneCfg.lanes = b.lanes.map(({ used, ...l }) => l); laneCfg.pools = (b.pools ?? laneCfg.pools).map(({ used, ...p }) => p);
    return json(laneBody());
  };
  // ---- Reads ----------------------------------------------------------------------------------------------
  // The stop sign, as the engine sends it: `signed` on every ticket, and on a signed outcome head `holdsWork` when every ticket
  // outside it that one of its tickets waits on is done.
  const holdsWork = (o) => {
    const mine = [...tickets.values()].filter((t) => t.id === o.id || t.parent === o.id), ids = new Set(mine.map((t) => t.id));
    return mine.flatMap((t) => t.blockers ?? []).filter((b) => !ids.has(b) && tickets.has(b)).every((b) => tickets.get(b).stage === 'done');
  };
  const list = () => [...tickets.values()].map((t) => ({ ...t, signed: !!t.signed, ...(t.job === 'outcome' && t.signed ? { holdsWork: holdsWork(t) } : {}) }));
  const detail = (id) => {
    const t = tickets.get(id);
    return t && { ...t, entries: (entries.get(id) ?? []).slice().sort((a, b) => a.at - b.at || a.n - b.n).map(clean), runs: runs.filter((r) => r.ticket === id) };
  };
  const blocked = (t) => (t.blockers ?? []).some((b) => tickets.get(b) && tickets.get(b).stage !== 'done');
  const next = () => {
    const used = Object.fromEntries(lanes().map((l) => [l.id, l.running]));
    const out = [];
    for (const t of list().filter((x) => x.stage === 'ready' && !blocked(x)).sort((a, b) => b.rank - a.rank)) {
      const l = lanes().find((x) => x.id === t.lane) ?? lanes()[0];
      if (used[l.id] < l.max && out.length < 1) { used[l.id]++; out.push({ ticket: t.id, lane: l.id }); }
    }
    return out;
  };
  const stats = () => {
    const stages = {};
    for (const t of list()) stages[t.stage] = (stages[t.stage] ?? 0) + 1;
    const ls = lanes();
    return { stages, lanes: ls.map((l) => ({ id: l.id, used: l.running, max: l.max })),
      slots: { used: ls.reduce((a, l) => a + l.running, 0), total: config.slots }, claim_to_done: { last5: { avg_ms: avgMs } },
      paused: config.paused, host };
  };
  const why = (t) => {
    const q = (entries.get(t.id) ?? []).filter((e) => e.kind === 'question').at(-1);
    const answered = q && (entries.get(t.id) ?? []).some((e) => e.kind === 'answer' && e.round === q.round);
    if (t.stage === 'done') return 'It is done.';
    if (t.stage === 'running') return 'It is running now.';
    if (q && !answered) return `It waits for your answer to question ${q.round}.`;
    const open = (t.blockers ?? []).filter((b) => tickets.get(b) && tickets.get(b).stage !== 'done');
    if (open.length) return `It waits on ${open.join(', ')}.`;
    const n = next().find((x) => x.ticket === t.id);
    return n ? `It starts next in ${n.lane}.` : 'It is ready. It starts when a slot is free.';
  };

  // ---- Writes ---------------------------------------------------------------------------------------------
  const openQ = (id) => {
    const es = entries.get(id) ?? [];
    const q = es.filter((e) => e.kind === 'question').at(-1);
    return q && !es.some((e) => e.kind === 'answer' && e.round === q.round) ? q : null;
  };
  const addNote = (id, text, key) => {
    const t = tickets.get(id);
    if (!t || seenKeys.has(key)) return false;
    seenKeys.add(key);
    const q = openQ(id);
    if (q) entry(id, 'answer', { text }, Date.now(), q.round, 'ui');
    else entry(id, 'note', { text }, Date.now(), null, 'ui');
    if (['waiting', 'new', 'stopped'].includes(t.stage)) { t.stage = 'ready'; stageEntry(id, 'ready', Date.now()); }
    t.updated = Date.now();
    return true;
  };

  // A scripted planner: one clarifying question, one done-when line, a short plan. No model, no network.
  const planner = ({ outcome = {}, message = '' } = {}) => {
    const title = String(outcome.title ?? '').trim();
    const lines = (outcome.lines ?? []).map((l) => (typeof l === 'string' ? l : l?.text)).filter(Boolean);
    const text = `${title} ${message}`.toLowerCase();
    const topic = title || 'this outcome';
    const faster = /fast|slow|ms\b|speed|latency|fps|load/.test(text), online = /save|score|sync|account|online|share/.test(text), look = /look|art|sprite|sound|design|palette|theme/.test(text);
    const question = faster ? 'How fast is fast enough, and on which device?'
      : online ? 'Should this work with the network off, or only when signed in?'
      : look ? 'Which look comes first: day, night or both?'
      : 'How will you know this is done? Give one number or one thing you can play or try.';
    const line = faster ? 'Holds 60 fps on a 2019 phone for 5 minutes'
      : online ? 'Works with the network off'
      : look ? 'The art matches the palette on every screen'
      : `${topic} holds for 7 days with no new bug reports`;
    const plan = [
      { text: `Play ${topic.toLowerCase()} as it is today and write down the starting numbers`, after: [], job: 'research', est: '30 min' },
      { text: 'Make the smallest change that moves the first number', after: [1], job: 'build', est: '45 min' },
      { text: 'Add a check to the build that fails when the number gets worse', after: [2], job: 'build', est: '30 min' },
      { text: 'Ask you to choose between the two best options, with test results', after: [2], job: 'review', est: 'waits for you' },
      { text: 'Ship the chosen option to a test link first', after: [3, 4], job: 'build', est: '40 min' },
      { text: 'Play it for a week and report', after: [5], job: 'research', est: '7 days' },
    ].slice(0, faster || online || look ? 6 : 4);
    const lesson = online ? ['Save progress on the device before any online step'] : [];
  };

  // ---- What's new: the notes feed (GET /api/notes), newest first: the 0.12 to 0.20 notes with their pictures and steps, and an
  // older note with neither ----------------------------------------------------------------------------------------------
  const VERSION = '0.20.1';
  const NOTES = [...NOTES_FEED, { version: '0.9.0', date: '2026-12-11', title: 'Stop work at any outcome', sentence: 'Put a stop sign on an outcome, and nothing runs at it or after it until you take it off.' }];
  const verParts = v => String(v ?? '').replace(/^v/, '').split('.').map(Number);
  const newer = (a, b) => { const x = verParts(a), y = verParts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
  const notesSince = since => ({ entries: since ? NOTES.filter(e => newer(e.version, since)) : NOTES });

  // ---- Routing --------------------------------------------------------------------------------------------
  const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
  const miss = () => json({ error: 'no route' }, 404);

  // ---- Chat: a scripted agent for POST /api/outcomes/:id/chat, in the AI SDK's UI message stream format -----------------
  // No model: it reads the outcome (read_outcome) and answers with its counts and open lines, or files a ticket (file_ticket)
  // when the words ask for one. The engine's agent has the same two kinds of tool: reads, and file a ticket or an outcome.
  const chatChunks = (o, text) => {
    const kids = [...tickets.values()].filter((t) => t.parent === o.id);
    const by = (s) => kids.filter((t) => t.stage === s).length;
    const said = (s) => [...s.matchAll(/\S+\s*/g)].map((m) => m[0]);
    const words = (id, s) => [{ type: 'text-start', id }, ...said(s).map((delta) => ({ type: 'text-delta', id, delta })), { type: 'text-end', id }];
    const tool = (toolCallId, toolName, input, output) => [{ type: 'tool-input-start', toolCallId, toolName }, { type: 'tool-input-available', toolCallId, toolName, input }, { type: 'tool-output-available', toolCallId, output }];
    const ask = /\b(file|add|open|create|make)\b[\s\S]*\b(ticket|outcome)\b/i.exec(text);
    let body;
    if (ask) {
      const kind = /outcome/i.test(ask[2]) && !/ticket/i.test(text) ? 'outcome' : 'ticket';
      const title = text.replace(/^[\s\S]*?\b(ticket|outcome)\b\s*(to|for|that|:|-)?\s*/i, '').replace(/[.?!\s]+$/, '') || 'Look into this';
      const id = `OF-${400 + tickets.size}`;
      const t = { id, title: title[0].toUpperCase() + title.slice(1), stage: 'new', updated: Date.now(), ...(kind === 'ticket' ? { parent: o.id, outcome: o.id, repo: o.repo, lane: o.lane } : { job: 'outcome', body: 'Done when\n- [ ] ' + title + '\n' }) };
      add(t);
      body = [...tool('c1', `file_${kind}`, { title: t.title, ...(kind === 'ticket' ? { parent: o.id } : {}) }, { id, title: t.title, stage: 'new' }),
        ...words('t1', `Filed ${id}, "${t.title}"${kind === 'ticket' ? ` under ${o.id}` : ''}. It waits in New until it is picked up.`)];
    } else {
      const open = [...String(o.body ?? '').matchAll(/^- \[ \] (.+)$/gm)].map((m) => m[1]);
      body = [...tool('c1', 'read_outcome', { id: o.id }, { tickets: kids.length, done: by('done'), running: by('running'), waiting: by('waiting'), openLines: open }),
        ...words('t1', `${o.id} has ${kids.length} tickets: ${by('done')} done, ${by('running')} running and ${by('waiting')} waiting on you.${open.length ? `\n\nStill open:\n${open.map((l) => `- ${l}`).join('\n')}` : '\n\nEvery Done when line is met.'}`)];
    }
    return [{ type: 'start', messageId: `m${Date.now().toString(36)}` }, { type: 'start-step' }, ...body, { type: 'finish-step' }, { type: 'finish' }];
  };
  const chat = (o, req) => {
    const last = (req.messages ?? []).filter((m) => m.role === 'user').at(-1);
    const text = (last?.parts ?? []).filter((p) => p.type === 'text').map((p) => p.text).join(' ');
    const chunks = chatChunks(o, text), enc = new TextEncoder();
    const stream = new ReadableStream({ async pull(ctl) {
      const c = chunks.shift();
      if (!c) { ctl.enqueue(enc.encode('data: [DONE]\n\n')); ctl.close(); return; }
      await new Promise((r) => setTimeout(r, c.type === 'text-delta' ? 35 : 250));
      ctl.enqueue(enc.encode(`data: ${JSON.stringify(c)}\n\n`));
    } });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } });
  };

  // A question's chat: one per ticket, kept for the whole question (every round), answered by a read-only agent that changes nothing, as the
  // engine's does. It reads the open question; it cannot answer it, add an option or change a document.
  const qchats = new Map(); // ticket -> [UI message]
  const qchatOf = (id) => qchats.get(id) ?? qchats.set(id, []).get(id);
  const qchat = (id, req) => {
    const list = qchatOf(id), last = (req.messages ?? []).filter((m) => m.role === 'user').at(-1);
    const text = (last?.parts ?? []).filter((p) => p.type === 'text').map((p) => p.text).join(' ');
    const q = (entries.get(id) ?? []).filter((e) => e.kind === 'question').at(-1);
    const reply = `${q ? `The question is: ${String(q.body?.text ?? '').slice(0, 200)}` : 'No question is open for this ticket.'} I only read. I cannot answer it, add an option or change its document. Write your answer in the answer field.`;
    list.push({ id: `u${list.length}`, role: 'user', parts: [{ type: 'text', text }] }, { id: `a${list.length}`, role: 'assistant', parts: [{ type: 'text', text: reply }] });
    const chunks = [{ type: 'start', messageId: `q${list.length}` }, { type: 'start-step' }, { type: 'text-start', id: 't1' }, { type: 'text-delta', id: 't1', delta: reply }, { type: 'text-end', id: 't1' }, { type: 'finish-step' }, { type: 'finish' }];
    const enc = new TextEncoder();
    const stream = new ReadableStream({ async pull(ctl) {
      const c = chunks.shift();
      if (!c) { ctl.enqueue(enc.encode('data: [DONE]\n\n')); ctl.close(); return; }
      await new Promise((r) => setTimeout(r, 120));
      ctl.enqueue(enc.encode(`data: ${JSON.stringify(c)}\n\n`));
    } });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } });
  };

  // A work stream graph's layout (cards, frames, notes), kept for this page only, as the engine keeps it.
  const layouts = new Map();
  const layoutOf = (ws) => layouts.get(ws) ?? layouts.set(ws, { cards: {}, frames: {}, notes: {} }).get(ws);
  const handle = async (url, init = {}) => {
    const method = String(init.method ?? 'GET').toUpperCase();
    const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const [a, b, c] = parts;
    if (a === 'questions' && b && c === 'chat' && method === 'GET') return json({ messages: qchatOf(b) });
    if (a === 'streams' && b && c === 'layout') {
      const [, , , kind, item] = parts, l = layoutOf(b);
      if (!kind && method === 'GET') return json({ stream: b, ...l });
      if (!l[kind] || !item) return miss();
      if (method === 'PUT') { const it = JSON.parse(init.body ?? 'null'); if (kind === 'notes' && [...(it?.text ?? '')].length > 80) return json({ error: 'a note is at most 80 characters', code: 'layout_refused', details: { problems: [], layout: { stream: b, ...l } } }, 409); l[kind][item] = it; }
      else if (method === 'DELETE') delete l[kind][item];
      else return miss();
      return json({ stream: b, ...l });
    }
    let body = {};
    if (method === 'POST' || method === 'PUT') { try { body = JSON.parse(init.body ?? '{}') ?? {}; } catch { return json({ error: 'bad json' }, 400); } }
    if (method === 'GET') {
      if (a === 'tickets' && !b) return json(list());
      if (a === 'tickets' && b && !c) { const d = detail(b); return d ? json(d) : json({ error: 'not found' }, 404); }
      if (a === 'tickets' && b && c === 'why') { const t = tickets.get(b); return t ? json({ ticket: t, why: why(t) }) : json({ error: 'not found' }, 404); }
      if (a === 'runs' && !b) return json(runs);
      if (a === 'lanes' && !b) return json(laneBody());
      if (a === 'next' && !b) return json(next());
      if (a === 'cells' && !b) return json({ local: [null, null, null, null], remote: [null, null], burst: null, burstCells: [], limits: { remote: 2, burst: 0, maxCells: 4 },
        free: [{ kind: 'local', code: 'no-ready', why: 'No ready ticket fits this slot' }, { kind: 'remote', code: 'no-ready', why: 'No ready ticket fits this slot' }],
        waiting: [{ ticket: 'DEMO-12', title: 'Add a page', code: 'pr-turn', why: 'Waits its turn to open a pull request' }] }); // idle cells: Settings and New outcome no longer show a missing-route pill on the demo
      if (a === 'stats' && !b) return json(stats());
      if (a === 'lessons' && !b) return json(lessons);
      if (a === 'integrations' && !b) return json(integrations);
      if (a === 'config' && !b) return json({ ...config });
      if (a === 'roles' && !b) return json(roles());
      if (a === 'statuses' && !b) return json(statusesBody());
      if (a === 'questions' && !b) return json([...tickets.keys()].flatMap((id) => { const q = openQ(id); return q ? [{ ticket: id, round: q.round, at: q.at, ...q.body }] : []; }));
      if (a === 'metrics' && !b) return json(metrics[url.searchParams.get('ticket')] ?? []);
      if (a === 'reports' && b && !c) { const r = reportOf(b); return r ? json(r) : json({ error: 'no report' }, 404); }
      if (a === 'version' && !b) return json({ version: VERSION, api: VERSION });
      if (a === 'notes' && !b) return json(notesSince(url.searchParams.get('since')));
      if (a === 'blobs' && b && blobs.has(b)) return new Response(blobs.get(b), { headers: { 'content-type': 'text/markdown' } });
      return miss(); // includes /api/stream: the page falls back to polling
    }
    if (method === 'PUT') {
      if (a === 'lanes' && !b) return saveLanes(body);
      if (a === 'lanes' && b === 'order') { // PUT /api/lanes/order { ids }: every lane id once, as the engine checks it
        const ids = body?.ids, known = laneCfg.lanes.map((l) => l.id);
        if (!Array.isArray(ids) || ids.length !== known.length || new Set(ids).size !== ids.length || !known.every((id) => ids.includes(id))) return json({ error: 'ids must name every lane once' }, 400);
        laneCfg.lanes = ids.map((id) => laneCfg.lanes.find((l) => l.id === id));
        return json(laneBody());
      }
      if (a === 'statuses' && !b) { stOwn = { in: { ...body.in }, out: { ...body.out } }; return json(statusesBody()); }
      if (a === 'tickets' && b && c === 'blockers') { // PUT /api/tickets/:id/blockers { add, remove }: a loop is refused, as the engine does
        const t = tickets.get(b);
        if (!t) return json({ error: 'not found' }, 404);
        const reaches = (from, to, seen = new Set()) => from === to || (!seen.has(from) && (seen.add(from), (tickets.get(from)?.blockers ?? []).some((x) => reaches(x, to, seen))));
        for (const x of body.add ?? []) if (!tickets.has(x)) return json({ error: `no ticket ${x}`, code: 'no_blocker' }, 400); else if (reaches(x, b)) return json({ error: 'the block would make a loop', code: 'cycle' }, 400);
        t.blockers = [...new Set([...(t.blockers ?? []).filter((x) => !(body.remove ?? []).includes(x)), ...(body.add ?? [])])];
        t.updated = Date.now();
        return json(t);
      }
      if (a === 'tickets' && b && c === 'sign') { // PUT /api/tickets/:id/sign { signed }: an outcome only
        const t = tickets.get(b);
        if (!t) return json({ error: 'not found' }, 404);
        if (typeof body.signed !== 'boolean') return json({ error: 'signed must be true or false', code: 'bad_request' }, 400);
        if (t.job !== 'outcome') return json({ error: 'not an outcome', code: 'not_outcome' }, 400);
        t.signed = body.signed; t.updated = Date.now();
        return json(list().find((x) => x.id === b));
      }
      if (a === 'outcomes' && b && c === 'place') { // PUT /api/outcomes/:id/place { order }
        const t = tickets.get(b);
        if (!t) return json({ error: 'no outcome' }, 404);
        if (!Number.isInteger(body.order)) return json({ error: 'order must be a whole number' }, 400);
        t.order = body.order; t.updated = Date.now();
        return json({ id: b, lane: t.lane ?? null, order: body.order });
      }
      return miss();
    }
    if (method === 'POST') {
      if (a === 'lessons' && b && !c) { // keep, drop or reword a lesson
        const l = lessons.find((x) => x.id === b);
        if (!l) return json({ error: 'not found' }, 404);
        if (['active', 'dropped', 'proposed'].includes(body.state)) l.state = body.state;
        if (['kept', 'retired', 'proposed'].includes(body.status)) l.state = { kept: 'active', retired: 'dropped', proposed: 'proposed' }[body.status];
        if (typeof body.text === 'string' && body.text.trim()) l.text = body.text.trim();
        return json(l);
      }
      if (a === 'tickets' && b && c === 'notes') {
        if (!tickets.has(b)) return json({ error: 'not found' }, 404);
        const key = `note:${b}:${Date.now()}:${++entryCount}`;
        return json({ key, added: addNote(b, String(body.text ?? ''), key) });
      }
      if (a === 'events' && !b) {
        const key = body.key ?? `event:${Date.now()}:${++entryCount}`;
        if (seenKeys.has(key)) return json({ added: false });
        if (['note', 'answer', 'instruction', 'reply'].includes(body.type)) return json({ added: addNote(body.ticket, String(body.payload?.text ?? ''), key) });
        seenKeys.add(key);
        return json({ added: true });
      }
      if (a === 'planner' && !b) return json(planner(body));
      if (a === 'questions' && b && c === 'chat') return tickets.get(b) ? qchat(b, body) : json({ error: 'no ticket' }, 404);
      if (a === 'outcomes' && b && c === 'chat') { const o = tickets.get(b); return o ? chat(o, body) : json({ error: 'no outcome' }, 404); }
      if (a === 'roles' && b) { // POST /api/roles/:role { tool }
        const r = roleDefs.find((x) => x.role === b);
        if (!r || !r.tools.some((t) => t.id === body.tool)) return json({ error: `${body.tool} is not a ${b} tool` }, 400);
        config.companions[b] = body.tool;
        return json(roles().find((x) => x.role === b));
      }
      if (a === 'config' && !b) {
        if (typeof body.paused === 'boolean') config.paused = body.paused;
        if (Number.isInteger(body.slots) && body.slots >= 1 && body.slots <= 64) config.slots = body.slots;
        for (const [role, id] of Object.entries(body.companions ?? {})) {
          const r = roleDefs.find((x) => x.role === role);
          if (!r || !r.tools.some((t) => t.id === id)) return json({ error: `${id} is not a ${role} tool` }, 400);
          config.companions[role] = id;
        }
        return json({ ...config });
      }
      if (a === 'lanes' && b) {
        const l = laneDefs.find((x) => x.id === b); if (!l) return json({ error: 'not found' }, 404);
        if (['live', 'plan-only', 'off'].includes(body.mode)) l.mode = body.mode;
        if (Number.isInteger(body.max) && body.max >= 0 && body.max <= config.slots) l.max = Math.max(body.max, l.min ?? 0);
        return json(lanes().find((x) => x.id === b));
      }
      if (a === 'integrations' && b) {
        const i = integrations.find((x) => x.id === b); if (!i) return json({ error: 'not found' }, 404);
        if (url.pathname.endsWith('/install')) Object.assign(i, { installed: true, on: true });
        if (typeof body.enabled === 'boolean') { i.on = body.enabled; if (!i.on) i.mode = 'off'; else if (i.mode === 'off') i.mode = 'on'; }
        if (body.settings && typeof body.settings === 'object') setSettings(i, body.settings);
        return json(i);
      }
    }
    return miss();
  };

  const OPTIONAL = new Set(['lessons', 'integrations', 'metrics', 'planner', 'config', 'roles', 'statuses']);
  const merged = async (input, init, url, method, bodyText) => {
    const [a, b] = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const mine = b && tickets.has(b);
    if ((a === 'tickets' || a === 'outcomes' || a === 'reports') && mine) return handle(url, { method, body: bodyText });
    if (method === 'POST' && a === 'events') { try { const e = JSON.parse(bodyText ?? '{}'); if (tickets.has(e.ticket)) return handle(url, { method, body: bodyText }); } catch {} }
    const real = await realFetch(input, init).catch(() => null);
    if (OPTIONAL.has(a) && (!real || real.status === 404 || real.status === 405)) return handle(url, { method, body: bodyText });
    if (a === 'lanes' && b && method === 'POST' && (!real || real.status === 404)) return handle(url, { method, body: bodyText });
    if (a === 'lanes' && !b && method === 'GET' && real && (real.status === 404 || real.status === 405)) return handle(url, { method, body: bodyText });
    if (!real) throw new TypeError('Failed to fetch'); // the engine is not answering: say so, never a made-up 404
    if (!real.ok || method !== 'GET' || b || !['tickets', 'runs'].includes(a)) return real;
    const list = await real.clone().json().catch(() => null);
    if (!Array.isArray(list)) return real;
    if (Number(url.searchParams.get('offset') ?? 0) > 0) return real; // samples join the first page only, so paging adds them once
    const extra = a === 'tickets' ? [...tickets.values()].map((t) => ({ ...t, source: 'sample' })) : runs;
    return json(list.concat(extra));
  };

  useFetch((input, init) => {
    let url;
    try { url = new URL(typeof input === 'string' ? input : input?.url ?? String(input), globalThis.location?.href ?? 'http://localhost/'); }
    catch { return realFetch(input, init); }
    if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
    const method = String(init?.method ?? (typeof input === 'object' ? input?.method : undefined) ?? 'GET').toUpperCase();
    const bodyText = init?.body;
    return mix ? merged(input, init, url, method, bodyText) : handle(url, { method, body: bodyText });
  });
  return { now };
}
