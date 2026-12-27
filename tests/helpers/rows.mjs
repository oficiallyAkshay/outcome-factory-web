// The one ticket row builder for tests. The base row has the fields a real row carries (checked against
// tests/fixtures/window-board.json by tests/rows.test.mjs), `intent` included, so rules that read it see a real shape.
export const ticketRow = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', intent: 'open', updated: 1, ...extra });
