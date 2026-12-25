// Escaping for markup, the one copy every view shares. Pure, no state.

import { unlink } from '../model/text.js';

// Small helpers that every view shares: escaping, plural words, capital letters and clock and day words. Pure, no state.
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Escape text for HTML text and for attributes in either quote style.
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ESCAPES[c]);

// Text from the tracker or the engine, as markup: its links read as short words (model/text.js), then it is escaped.
export const prose = v => esc(unlink(v));
