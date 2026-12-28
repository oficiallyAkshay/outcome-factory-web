// SAMPLE numbers for the three looks of the website's numbers block. They are made up, never read from anywhere.
// The picked look reads products/outcome-factory.json from the footfall branch instead.
export const SAMPLE = {
  installs: 1200, users: 800, outcomesDone: 40, outcomesOpen: 12,
  ticketsDone: 900, ticketsOpen: 60, failureRate: 0.08, pullRequests: 700,
};
export const LABELS = {
  installs: 'Installs', users: 'Unique users', outcomesDone: 'Outcomes done', outcomesOpen: 'Outcomes open',
  ticketsDone: 'Tickets done', ticketsOpen: 'Tickets open', failureRate: 'Runs that failed', pullRequests: 'Pull requests',
};
export const fmt = (k, v) => v == null ? 'not enough data yet' : k === 'failureRate' ? `${Math.round(v * 100)}%` : v.toLocaleString('en-US');
