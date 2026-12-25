// Dev hooks for the page probes: present only when the address holds ?debug=1, so a plain load has no window.__ globals.
// __homeInfo() reads the Home as drawn: its state, its regions, and each group with the ids of its items.
export function installDevHooks(win = globalThis) {
  if (!new URLSearchParams(win.location?.search ?? '').has('debug')) return false;
  win.__homeInfo = () => {
    const root = win.document.querySelector('.wshome');
    if (!root) return null;
    const ids = el => [...el.querySelectorAll('[data-id]')].map(x => x.dataset.id);
    return {
      state: root.dataset.state ?? null,
      regions: [...root.querySelectorAll('[data-region]')].map(x => x.dataset.region),
      groups: [...root.querySelectorAll('[data-group]')].map(x => ({ group: x.dataset.group, ids: ids(x).length ? ids(x) : x.dataset.id ? [x.dataset.id] : [] })),
    };
  };
  return true;
}
