// The two planted questions the chat press (the engine's browser driver) clicks: a closed one and an open one. They exist only on a
// page the press opened with ?chatPlant in its address (S.chatPlant); a person's page never sets it, so no list of theirs holds them.
// They are drawn as real questions (same card, same Chat button, same chat pane), not as a separate widget.
export const PLANTED = { closed: 'planted-chat-closed', open: 'planted-chat-open' };
export const PLANTED_OUTCOME = 'planted-chat'; // the outcome that holds them, so the graph has a card to open beside
export const PLANTED_LANE = 'planted-chat'; // its own lane row, so the engine's lanes draw it and a saved work stream cannot hide it
export const PLANTED_IDS = [PLANTED.closed, PLANTED.open];
export const plantFlag = search => new URLSearchParams(search ?? '').has('chatPlant');

const ticket = (id, title) => ({ id, title, stage: 'waiting', updated: 1, parent: PLANTED_OUTCOME, lane: PLANTED_LANE, planted: true });
const entry = (text, at) => ({ kind: 'question', round: 1, at, body: { text, choices: [{ label: 'Yes' }, { label: 'No' }] } });

// The open one is the older, so it is the one a page shows first; the closed one is the next.
// The tickets and the question entries to add to the model while the flag is on; nothing while it is off.
export function planted(on) {
  if (!on) return { tickets: [], detail: {} };
  return {
    tickets: [{ id: PLANTED_OUTCOME, title: 'Planted chat questions', stage: 'running', updated: 1, lane: PLANTED_LANE, planted: true }, ticket(PLANTED.closed, 'Planted closed question'), ticket(PLANTED.open, 'Planted open question')],
    detail: { [PLANTED.closed]: { id: PLANTED.closed, entries: [entry('Is this planted question closed?', 2)] }, [PLANTED.open]: { id: PLANTED.open, entries: [entry('Is this planted question open?', 1)] } },
  };
}

// The engine's lanes with the planted lane added, only while the flag is on; a person's lanes are returned as they are.
export const withPlantedLane = (cfg, on) => (!on || !cfg?.lanes ? cfg : cfg.lanes.some(l => l.id === PLANTED_LANE) ? cfg : { ...cfg, lanes: [...cfg.lanes, { id: PLANTED_LANE, values: [], mode: 'live' }] });
