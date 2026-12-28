// A board as big as a real one, made up: many outcomes in the games lane, in chains of seven that start side by side, so the
// Graph is wider and taller than any window. installDemo adds it with ?demo&big. Each outcome has two tickets.
export function bigBoard(add, { outcomes = 63, chain = 7, from = 1000, ago = n => n, run = () => {} } = {}) {
  const placed = {};
  for (let o = 0; o < outcomes; o++) {
    const head = `BB-${from + o * 10}`, hot = o === 31 || o === 32;
    add({ id: head, title: `Made-up outcome ${o + 1}`, stage: hot ? 'running' : 'new', job: 'outcome', rank: 40, repo: 'runner-game',
      blockers: o % chain ? [`BB-${from + (o - 1) * 10}`] : [], updated: ago(o * 600000) });
    placed[head] = ['games', 10 + o];
    if (hot) run(`${head.slice(0, -1)}1`, 'main', 0.2, 0, 'running'); // a run on its first ticket: the outcome runs and the Graph opens on it
    for (let i = 1; i <= 2; i++) add({ id: `${head.slice(0, -1)}${i}`, title: `Made-up step ${o + 1}.${i}`, outcome: head, parent: head, repo: 'runner-game', lane: 'main', rank: 30 - i,
      stage: hot ? (i === 1 ? 'running' : 'waiting') : 'new', blockers: i === 2 ? [`${head.slice(0, -1)}1`] : [], updated: ago(o * 600000 + i * 60000) });
  }
  return placed;
}
