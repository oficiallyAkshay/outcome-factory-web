// Rules the page shares with the Mac app (mac/core.swift). tests/vectors/rules.json holds the answers both must give.

// A Done when heading is a whole line: "Done when" or "Kept true when", with optional "#" marks before and a colon after.
export const DONE_HEADING = /^[ \t]*#*[ \t]*(done when|kept true when)[ \t]*:?[ \t]*$/i;
export const DONE_HEADING_ANY = new RegExp(DONE_HEADING.source, 'im');

export const isDoneHeading = line => DONE_HEADING.test(line ?? '');

// A ticket the engine has not closed or cancelled: a row with no intent is open.
export const isOpen = t => (t?.intent ?? 'open') === 'open';

// What a ticket waits on: its blockers and, from an engine with API 0.19.0, the tickets its hold names (`blockedBy`).
export const waitIds = t => (t?.blockedBy?.length ? [...new Set([...(t.blockers ?? []), ...t.blockedBy])] : t?.blockers ?? []);
