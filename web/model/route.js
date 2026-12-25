// The address: #/view/id/tab/ticket, and the top tabs that remember their page. Pure.

export const VIEWS = ['home', 'outcomes', 'needs', 'graph', 'learning', 'setup'];

const TABS = ['overview', 'needs', 'plan', 'tickets', 'activity', 'chat'];

// #/outcomes/OF-40/plan/OF-46 · #/needs/OF-46 · #/learning · #/setup · #/new · #/ticket/OF-46
// #/ticket/ID is the one address every ticket link uses: it opens the ticket on its outcome when it has one,
// and on a page of its own when it has none.
export function parseHash(hash) {
  const parts = String(hash || '').replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  // Home (the workstream cards) opens on an empty hash. An unknown view still lands on the outcome list.
  const view = [...VIEWS, 'new', 'ticket'].includes(parts[0]) ? parts[0] : parts[0] ? 'outcomes' : 'home';
  // The outcome Runs tab merged into Activity; an old link to it lands there.
  if (view === 'outcomes') return { view, id: parts[1] || null, tab: parts[2] === 'runs' ? 'activity' : TABS.includes(parts[2]) ? parts[2] : 'overview', ticket: parts[3] || null };
  if (view === 'needs' || view === 'ticket') return { view, id: null, tab: null, ticket: parts[1] || null };
  if (view === 'graph') { // #/graph/@<workstream>/...: one workstream's graph; ~: no outcome open, an outcome picked
    const ws = parts[1]?.startsWith('@') ? parts[1].slice(1) || null : null, p = ws ? parts.slice(1) : parts;
    return { view, id: p[1] && p[1] !== '~' ? p[1] : null, tab: null, ticket: p[2] || null, ...(ws ? { ws } : {}) };
  }
  return { view, id: null, tab: null, ticket: null };
}

export function makeHash({ view, id, tab, ticket, ws = null }) {
  const e = encodeURIComponent;
  if (view === 'outcomes') return `#/outcomes${id ? `/${e(id)}${tab && (tab !== 'overview' || ticket) ? `/${tab}` : ''}${ticket ? `/${e(ticket)}` : ''}` : ''}`;
  if (view === 'needs') return `#/needs${ticket ? `/${e(ticket)}` : ''}`;
  if (view === 'ticket') return `#/ticket/${e(ticket ?? '')}`;
  if (view === 'graph') return `#/graph${ws ? `/@${e(ws)}` : ''}${id || ticket ? `/${id ? e(id) : '~'}${ticket ? `/${e(ticket)}` : ''}` : ''}`;
  return `#/${view}`;
}

// Each top tab (Home, Graph, Outcomes, Learning) keeps the last full address it showed: the workstream, the picked outcome, the pane
// tab, the open question. A click on a top tab goes back there, not to the tab's default; a fresh start restores it too.
const TOP_TABS = ['home', 'graph', 'outcomes', 'learning'];

export const topTab = view => (view === 'needs' ? 'outcomes' : TOP_TABS.includes(view) ? view : null); // the Needs page belongs to the Outcomes tab

// map: { tab: '#/address' }. Returns a new map with this address kept for its tab (an address with no top tab changes nothing).
export const rememberRoute = (map, hash) => { const tab = topTab(parseHash(hash).view); return tab ? { ...map, [tab]: hash } : map; };

// The address a top tab goes to: the one it kept when it is still that tab's own, else its default.
export const tabRoute = (map, tab, fallback) => { const h = map?.[tab]; return typeof h === 'string' && topTab(parseHash(h).view) === tab ? h : fallback; };
// Where the map is kept lives in core/persist.js; this file only decides.
