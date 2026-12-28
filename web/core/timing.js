// Every wait on the page, named, with the reason for its size. Each one is a guess about how fast the engine answers or how
// long a person needs to see something, so it lives here and not as a number in the middle of a line.

// ---- Talking to the engine ----------------------------------------------------------------------------------
export const POLL_MS = 5000; // how often to read the engine when the live stream is down: often enough to feel current, rare enough to be cheap
export const CALM_MS = 1500; // wait after a stream event for the burst to end, so one read covers it and the screen holds still
export const CALM_MAX_MS = 5000; // the longest a burst of events may hold the refresh back: a busy factory sends events with no quiet gap, and the page must still read
export const RETRY_MIN_MS = 2000; // the first wait before the live stream is tried again after it dropped; each try doubles it
export const RETRY_MS = 30000; // the longest wait between tries of the live stream (polling covers the gap)
export const START_TIMEOUT_MS = 10000; // how long the first read may take before the page says the engine did not answer
export const RUNNING_DRAW_MS = 30000; // a running ticket's "for 12 min" is time-derived, so redraw this often while anything runs
export const METERS_MS = 1000; // how often the machine meters are read while the page is in view
export const METERS_LATE_MS = 5000; // a read of the meters that has not answered for this long no longer holds back the next one
export const METRICS_TTL_MS = 60000; // an outcome's done-when values are read again when older than this
export const READ_BACKOFF_MAX_MS = 8000; // the longest wait between the reads of one answer or new ticket: each wait doubles up to this
export const GRAPH_FLY_DELAY_MS = 120; // after a card opens its question, the camera flies to it this much later (the card has drawn by then)

// ---- After an answer or a new idea ------------------------------------------------------------------------------
export const READ_POLL_MS = 1500; // how often to read again while an answer waits for the engine to read it
export const READ_TIMEOUT_MS = 45000; // give up showing "Reading your answer" after this; the next normal read tells the truth
export const SETTLE_MS = 15000; // after Send answer, the ticket is read again every READ_POLL_MS until it leaves Needs you, for this long at most
export const FRESH_DEDUPE_MS = 600; // reads of the same tickets this close together share one fetch (a click and the address change it makes)
export const FRESH_HOVER_MS = 150; // a hover that rests this long on a cell or a child row reads that ticket fresh

// ---- Messages that go away on their own -----------------------------------------------------------------------
export const COPIED_MS = 1500; // "Copied" shows this long on a copy button, then says Copy again
export const LINK_ERR_MS = 5000; // a failed link message stays long enough to read, then clears
export const ZOOM_ROOM_MS = 150; // a zoom that rests this long draws the graph again, so notes and frame names have room at that zoom
export const LAYOUT_WAIT_MS = 200; // a layout changed elsewhere waits in steps this long for the person's drag or unsent save to end
export const LAYOUT_RETRY_MS = 2000; // a work stream's layout the engine did not answer for is read again this long after
export const UNDO_MS = 10000; // the Undo after a change on the graph stays this long, then the change stands
export const EDIT_HOLD_MS = 60000; // a saved line or order change is kept on the page this long at most, until a read shows it
export const NOTICE_MS = 8000; // the "answered elsewhere" notice, a longer sentence, stays a little longer

export const FILED_SHOW_MS = 20000; // "Filed new outcome" stays on the card this long after the filing, so a person can read it

// ---- Cards and the graph ----------------------------------------------------------------------------------------
export const STEP_ROTATE_MS = 4000; // a review's steps take turns in the badge at this pace
export const AGE_TICK_MS = 1000; // the "3 min" on a cell counts up each second, patched in place
export const POP_WATCH_MS = 400; // how often to check that an open pop still has its card
export const POP_CLOSE_MS = 220; // the pause before a hover pop closes, so a slip of the mouse does not shut it
export const CHECK_WAIT_MS = 70000; // Check now gives up on the engine's answer after this: its command read may take 60 s (proof-read.mjs CODE_TIMEOUT)
export const FLY_MS = 420; // the camera's glide to a node
export const FLY_SETTLE_MS = 40; // the 'fly' class stays this long past the glide so its last frame is smooth
export const ENTER_MS = 600; // the entrance animation of a newly drawn graph
export const FIND_RING_MS = 4200; // the ring Find leaves on the line and the cell it opened to stays this long
export const DOUBLE_CLICK_MS = 400; // two clicks on a node this close together open it
export const HOLD_MAX_MS = 2000; // the longest a held pointer delays a draw, if its release never arrives

// ---- Timing what the person feels (core/times.js) -------------------------------------------------------------
export const TIMES_SEND_MS = 60000; // the window sends its timing rows to the engine this often (POST window-times)
export const TIMES_READ_LIMIT_MS = 30000; // a read or a save the engine has not answered by now is a timeout: it is timed as failed at this age
export const TIMES_STOPPED_MS = 100; // a read a page change stopped before it was this old is left out; an older one is timed as failed
export const TIMES_AWAY_MS = 3000; // a save that fails to connect this fast met an engine that is gone or restarting (held); a slower failure met one that hung
export const TIMES_CLICK_STALE_MS = 10000; // a click whose page never drew in full by now is left out
export const TIMES_CLICK_IDLE_MS = 60; // a click that has asked for no draw by now changes no page: its timing is dropped
export const SAVE_RETRY_MS = 3000; // a save that waits for the engine is sent again this often (and at once when the browser says it is online)

// ---- A restart the open window lives through (core/away.js) ---------------------------------------------------
export const READ_RETRY_MIN_MS = 1000; // a read the engine refused is asked again after this wait; each try doubles it
export const READ_RETRY_MAX_MS = 8000; // the longest wait between two asks of one read
export const READ_RETRY_LIMIT_MS = 300000; // a read the engine keeps refusing is asked again for this long (an update took 124 s) before it gives up
export const TIMES_CRASH_MS = 20000; // an engine away longer than this was not a restart: the row says crash
