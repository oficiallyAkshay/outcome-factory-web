// The machine meters of the graph: GET /api/meters in, one entry per figure out, each with what its card says.
// Data in, data out: no clock (a held time is passed on as its start), no DOM. A figure the engine does not send is left out.
import { heatNote } from './tickets.js';

const GB = 1024 ** 3;
const pct = n => (n < 10 ? String(Math.round(n * 10) / 10) : String(Math.round(n)));
const gb = bytes => { const n = bytes / GB; return n < 100 ? String(Math.round(n * 10) / 10) : String(Math.round(n)); };
const num = n => Math.round(n).toLocaleString('en-US');
const usd = n => `$${num(n)}`;
const day = at => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const dayTime = at => `${new Date(at).toLocaleDateString('en-US', { weekday: 'short' })} ${new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(':00 ', ' ')}`;
const has = v => typeof v === 'number' && Number.isFinite(v);

export const HISTORY_MS = 120_000; // the cards chart the last two minutes

const sample = m => ({
  cpu: m.cpu?.busy ?? null,
  load: has(m.load?.one) && m.host?.cores ? m.load.one / m.host.cores : null,
  ram: m.memory?.total ? (1 - m.memory.free / m.memory.total) * 100 : null,
});
// The page's own short memory of what it read, oldest first, for the charts: { at, cpu, load (per core), ram (% used) }, and the
// same three of the other machine as `remote`.
export function history(list, m) {
  if (!m || !has(m.at)) return list;
  const s = { at: m.at, ...sample(m), ...(m.remote ? { remote: sample(m.remote) } : {}) };
  return [...list.filter(x => x.at > m.at - HISTORY_MS && x.at < m.at), s];
}

const series = (hist, k) => hist.map(x => x[k]).filter(has);
const chart = (values, more) => (values.length > 1 ? { values, ...more } : null);
const unread = (key, label, group, why) => ({ key, label, group, value: why ? '–' : 'Reading…', faint: true, card: { head: why ? 'Not read' : 'Reading…', note: why ? `Could not read: ${why}.` : '' } });

function cpu(m, hist) {
  const v = series(hist, 'cpu');
  return {
    key: 'cpu', label: 'CPU', group: 'machine', value: `${m.cpu.busy}%`,
    card: {
      head: `${m.cpu.busy}% busy`, sub: m.host?.cores ? `${m.host.cores} cores` : '',
      chart: chart(v, { max: 100, unit: '%', label: 'Busy, last 2 minutes' }),
      tables: [
        v.length > 1 ? { rows: [['Average', `${Math.round(v.reduce((a, b) => a + b, 0) / v.length)}%`], ['Peak', `${Math.max(...v)}%`]] } : null,
        m.procs?.cpu?.length ? { head: ['Using it now', 'Of the machine'], rows: m.procs.cpu.map(p => [p.n > 1 ? `${p.name} (${p.n})` : p.name, `${p.pct}%`]) } : null,
      ].filter(Boolean),
    },
  };
}

function load(m, hist) {
  const L = m.load, cores = m.host?.cores || 1, per = n => (n / cores).toFixed(2);
  const trend = !has(L.fifteen) ? '' : L.one > L.fifteen * 1.1 ? 'rising' : L.one < L.fifteen * 0.9 ? 'falling' : 'steady';
  return {
    key: 'load', label: 'Load', group: 'machine', value: L.one.toFixed(1),
    card: {
      head: `${per(L.one)} per core`, sub: `${L.one / cores > 1 ? 'work waits for a core' : 'no work waits'}${trend ? ` · ${trend}` : ''}`,
      chart: chart(series(hist, 'load'), { ref: 1, refLabel: '1 per core', label: 'Load per core, last 2 minutes' }),
      tables: [{ head: ['Average over', 'Per core'], rows: [['1 min', L.one], ['5 min', L.five], ['15 min', L.fifteen]].filter(r => has(r[1])).map(([k, n]) => [k, per(n)]) }],
    },
  };
}

function ram(m, hist) {
  const { total, free } = m.memory, used = total - free;
  return {
    key: 'ram', label: 'RAM', group: 'machine', value: `${Math.round((used / total) * 100)}%`,
    card: {
      head: `${gb(free)} GB free`, sub: `of ${gb(total)} GB`,
      bar: [{ n: used, show: `${gb(used)} GB`, label: 'used', tone: 'ink' }, { n: free, show: `${gb(free)} GB`, label: 'free', tone: 'free' }],
      chart: chart(series(hist, 'ram'), { max: 100, unit: '%', label: 'Memory used, last 2 minutes' }),
      tables: m.procs?.memory?.length ? [{ head: ['Holding it now', 'GB'], rows: m.procs.memory.map(p => [p.n > 1 ? `${p.name} (${p.n})` : p.name, (p.bytes / GB).toFixed(1)]) }] : [],
    },
  };
}

// The disk reads as free space: amber under 15% free, red at 7.5% or less.
function disk(m) {
  const { total, free } = m.disk, share = (free / total) * 100;
  const tone = share <= 7.5 ? 'bad' : share < 15 ? 'warn' : '';
  return {
    key: 'disk', label: 'Disk free', group: 'machine', value: `${pct(share)}%`, tone,
    card: {
      head: `${gb(free)} GB free`, sub: `of ${gb(total)} GB`,
      bar: [{ n: total - free, show: `${gb(total - free)} GB`, label: 'used', tone: 'ink' }, { n: free, show: `${gb(free)} GB`, label: 'free', tone: tone || 'free' }],
      note: tone === 'bad' ? 'Very low: 7.5% free or less.' : tone === 'warn' ? 'Low: under 15% free.' : '',
    },
  };
}

function thermal(t, { slots, guard }) {
  if (!t.state) return unread('thermal', 'Heat', 'machine', t.error);
  if (t.state !== 'hot') return null; // a machine is taken as cool: Heat shows only while it is hot
  const hot = t.state === 'hot', word = hot ? 'Hot' : 'Cool';
  const rows = t.since ? [[`${word} for${t.exact ? '' : ' at least'}`, { since: t.since, mode: 'for' }]] : [];
  if (slots?.total) rows.push(['Slots now', `${slots.used} of ${slots.total}`]);
  if (heatNote(slots)) rows.push(['Why fewer', heatNote(slots)]);
  if (guard) rows.push(['New runs wait', String(guard)]);
  const head = t.from === 'engine' ? (hot ? 'Hot: no new run starts' : 'Cool: new runs can start') : word;
  return {
    key: 'thermal', label: 'Heat', group: 'machine', value: word, flame: true, tone: 'warn', // the time it has been hot is on the hover card, not in the strip
    card: { head, tables: rows.length ? [{ rows }] : [], note: t.from === 'engine' ? 'The load guard of Outcome Factory decides.' : '' },
  };
}

function units(u) {
  if (!has(u.left)) return unread('units', 'Units left', 'limits', u.error);
  const resets = u.accounts.filter(a => has(a.resetsAt)).sort((a, b) => a.resetsAt - b.resetsAt);
  const rows = [
    ...u.accounts.map(a => [`Account ${a.label}`, has(a.left) ? num(a.left) : '–', has(a.resetsAt) ? dayTime(a.resetsAt) : '–']),
    ...u.out.map(a => [`Account ${a.label}`, { chip: a.why, tone: 'warn' }, 'Not counted']),
  ];
  return {
    key: 'units', label: 'Units left', group: 'limits', value: `${num(u.left)}/${num(u.total)}`,
    card: {
      head: resets[0] ? `Next reset ${dayTime(resets[0].resetsAt)}` : `${num(u.left)} units left`, sub: resets[0] ? `Account ${resets[0].label}` : '',
      bar: [{ n: u.used, show: num(u.used), label: 'used', tone: 'ink' }, { n: u.left, show: num(u.left), label: 'left', tone: 'free' }, { n: u.unread, show: num(u.unread), label: 'not read', tone: 'hatch' }],
      tables: rows.length ? [{ head: ['Account', 'Left', 'Reset'], rows }] : [],
      note: u.stale ? 'The last read failed. These are older figures.' : '',
    },
  };
}

function credit(c) {
  if (!has(c.usd)) return unread('credit', 'API credit', 'limits', c.error);
  const dated = c.keys.some(k => has(k.nextAt));
  const rows = c.keys.map(k => [
    /^\d+$/.test(k.label) ? `Key ${k.label}` : k.label,
    has(k.usd) ? { chip: usd(k.usd), tone: k.usd <= 0 ? 'warn' : 'ok' } : { chip: 'not known', tone: 'warn' },
    ...(dated ? [has(k.nextAt) ? day(k.nextAt) : '–'] : []),
  ]);
  return {
    key: 'credit', label: 'API credit', group: 'limits', value: usd(c.usd),
    card: {
      head: `${usd(c.usd)} left`, sub: c.keys.length ? `${c.keys.length} ${c.keys.length === 1 ? 'key' : 'keys'}` : '',
      tables: rows.length ? [{ head: ['Key', 'Left', ...(dated ? ['Next grant'] : [])], rows }] : [],
      asOf: c.asOf, note: c.stale ? 'The last read failed. These are older figures.' : '',
    },
  };
}

const MACHINE = [['load', 'Load'], ['ram', 'RAM'], ['disk', 'Disk free'], ['thermal', 'Heat']];
export const LOCAL_NAME = 'This Mac', REMOTE_NAME = 'Remote Mac'; // the other machine's own name comes from the engine (remote.name)
// A figure of the other machine: the same figure under its own key and group, so the two rows never share a key.
const far = x => ({ ...x, key: `remote-${x.key}`, group: 'remote' });

// Every figure in strip order, as Reading…: the strip before the first reading, in its final shape, so the graph's first view
// (camera.js seenTop) starts the cards under it and the figures that come in never cover a card. two: the last read had the other
// machine too, so its row is held as well.
export const metersReading = (two = false) => [
  ...MACHINE.map(([k, l]) => unread(k, l, 'machine')), ...(two ? MACHINE.map(([k, l]) => far(unread(k, l, 'machine'))) : []),
  unread('units', 'Units left', 'limits'), unread('credit', 'API credit', 'limits')].filter(x => x.key !== 'thermal' && x.key !== 'remote-thermal');

// One machine's five figures in strip order; a figure it does not send is left out.
const machine = (m, hist, more) => [
  has(m.load?.one) ? load(m, hist) : null,
  m.memory?.total ? ram(m, hist) : null,
  m.disk?.total ? disk(m) : null,
  m.thermal ? thermal(m.thermal, more) : null,
].filter(Boolean);

function remote(r, hist) {
  if (!r.memory) return MACHINE.map(([k, l]) => far(unread(k, l, 'machine', r.error)));
  const list = machine(r, hist.map(x => x.remote ?? {}), {}).map(far);
  return r.stale ? list.map(x => ({ ...x, faint: true, card: { ...x.card, asOf: r.asOf, note: 'The last read failed. These are older figures.' } })) : list;
}

// The name of each machine's row, only when there are two to tell apart.
export const machineNames = m => (m?.remote ? { machine: LOCAL_NAME, remote: m.remote.name || REMOTE_NAME } : null);

// The figures in strip order: this machine, the other machine when the engine reads one, then the limits.
// hist: from history(); slots and guard: the engine's stats, for the hot or cool card.
export function meters(m, { hist = [], slots = null, guard = null } = {}) {
  if (!m) return [];
  return [
    ...machine(m, hist, { slots, guard }),
    ...(m.remote ? remote(m.remote, hist) : []),
    m.units ? units(m.units) : null,
    m.credit ? credit(m.credit) : null,
  ].filter(Boolean);
}
