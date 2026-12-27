# Question chat, run end to end on a copy of the board

Engine from main on a copy of the board data (own database, own port, no tracker). Real reply agent. Screens at 1440x1000.

| File | State |
|---|---|
| 1-closed-with-button.png | Open question with the chat closed and its button |
| 2-pane-open-history.png | Pane open with the history |
| 3-failed-reply-send-again.png | A reply that failed, with Try again (a stored picture was hidden to force it) |
| 4-closed-read-only.png | Closed question: the chat reads, takes no message |

What the run found:

- The stage, round, answer and note records did not change on a chat message, and the question stayed open.
- The reply named its sources (option number, question, session record) and said it read only part of the session.
- The same messages showed on the Needs page and in the graph's question box, after an engine restart, and after a new round opened.
- The answer instruction held the chat under the header that says the answer wins.
- Fault: the page drew no history and a send did not reach the engine. The engine keeps messages as text with a sender, and the chat reads AI SDK messages. `web/qchat-wire.js` now converts both ways.
- Fault: an address for a ticket with no open question drew an empty page. It now says so and keeps the closed chat readable.
