// The user's actions a What's new walkthrough step may wait for. Each place that does one says so here, by its name; while a
// walkthrough shows, ctl/whatsnew.js marks the page with it (`<html data-did="…">`, cleared at each step), so a step whose
// `until` is the action's part (`[data-did~="<name>"]`) moves on once the user does it, and stays until then. The engine's
// the action list names each action with its control and that part; a new action here is added there too.
export const ACTIONS = Object.freeze({
  'text-size': { about: 'pick a text size on a card note or a frame name', control: '.tsz' },
  undo: { about: 'Cmd+Z on a graph takes back its last change', control: '.gcanvas' },
  select: { about: 'Cmd+drag a box that selects cards', control: '.gcanvas' },
  'card-move': { about: 'drag a card, or the selected cards, to a new spot', control: '.oc-card' },
  'note-save': { about: 'keep the text of a card note', control: '.gnote.edit' },
  'wait-why': { about: 'hover a muted Done when line, so what it waits on shows', control: '.oc-row.wait' },
  'line-card': { about: 'hover or focus a Done when line with a fingerprint, so its proof card shows', control: '.oc-row[data-line]' },
  'fault-sent': { about: 'tap Send report on the Mac app\'s fault report ask', control: '.st-sw[data-act="app:set:metrics"]' },
  'update-check': { about: 'press Check now for an update', control: 'button[data-act="app:op:checkUpdates"]' },
});
export const shows = name => `[data-did~="${name}"]`;

const ears = new Set();
export function did(name) {
  if (!Object.hasOwn(ACTIONS, name)) throw new Error(`Unknown action: ${name}`);
  for (const f of ears) f(name);
}
export const hear = f => { ears.add(f); return () => ears.delete(f); };
