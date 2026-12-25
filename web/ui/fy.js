// The "For you" badge: its word and its markup (model/cells.js forYou decides which ticket gets one). Pure.

const INBOX = '<svg class="fyi" viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M2 9.5l2-6h8l2 6v3H2z M2 9.5h3.5l1 1.5h3l1-1.5H14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';

export const fyWord = f => (f === 'f' ? 'Findings to you' : 'For you');

export const FY = f => (f ? `<b class="fy ${f}" title="${f === 'f' ? 'Its findings come to you for a pick first' : 'A ticket for you'}">${f === 'f' ? INBOX : ''}${fyWord(f)}</b>` : '');
