# Copywriting: Outcome Factory words

This table holds the Outcome Factory names, state words, actions and notifications for all product text.

| Area | Rule |
|---|---|
| Product | "Outcome Factory". Never "OF" alone, "the system", "the bot", "the AI", "the platform". Never "we" or "I". |
| Factory and engine | "factory" only in "Factory name" and the pause control. "engine" only where the app and the engine can differ (start errors, updates, Settings > Start command); never "backend", "server", "daemon". |
| Outcome | "outcome": what is true when the work is done. "one-time outcome" or "ongoing outcome", never "recurring" or "evergreen". Not "goal", "epic", "project". |
| Outcome lines | "Done when line" (one-time) and "Kept true when line" (ongoing). Not "criterion", "SLO", "invariant". |
| Work units | "workstream" (never "lane" in product text), "wave" (not "phase" or "stage"), "ticket" (not "task", "issue", "card"), "run" (not "job" or "session"), "slot" (not "seat" or "worker"), "job" only for the kind of work in Settings and run details. |
| Talk with a run | "question" with rounds, "answer" (not "reply"), "option" with a letter (A, B, C), "note" (not "comment"). |
| Learning | "lesson" (not "learning", "memory", "insight"). "check" for a test or gate a ticket waits on (never "CI" or "pipeline"). |
| Other nouns | "plan", "planner" (not "assistant" or "AI"), "pull request", "repository", "By hand" for a step a person does outside the product, "Sample" for demo data. |
| Views | Home, Graph, Outcomes, Learning, Settings; inside an outcome: Overview, Needs you, Plan, Tickets, Activity, Chat. The same names on page tabs, the View menu, the menu bar and keys help. A view the page no longer has does not show in a menu. |
| Ticket states | Ready, Running, Needs you, Waits on a check, Done, Stopped. A tracker ticket marked in progress with no run says "Waiting for a slot" (and why) when no slot is free, else "Waiting to restart". |
| Run states | Running, Finished, Failed, Interrupted, Paused, Canceled. |
| Outcome states | One-time: Open, Running, Reached. Ongoing: Holding, Slipped. Done when line: Met, Not met, Watched. |
| Workstream states | Needs you, Running, Ready, Paused, Done. |
| Lesson states | To review, In use, Retired. |
| Engine states | Connection: Live, Connecting; no answer shows `Outcome Factory does not answer` with the age of the data, never "Offline" or "Polling". Menu bar: Running, Paused, Needs you, Idle, Not answering; an engine that answers with an HTTP error shows `Error 500` (its code) and `It said: <reason>`, never "Not answering". |
| Actions | Pause all and Resume all (Home, menu bar, Settings). Pause and Resume for one workstream. Refresh. Send answer. Send (a note). Retire and Use again. New outcome. Close. Try again. |
| Notifications | Four kinds, one wording each, the same in Settings > Notifications. Question: `OF-46 needs you`, body the question. Ticket stopped: `OF-44 stopped`, body the title. Outcome done: `Outcome OF-40 is done`, body the title. Engine down: `Outcome Factory does not answer`, body `No answer for 15 seconds.` More than 3 of one kind: `4 questions need you`. |
