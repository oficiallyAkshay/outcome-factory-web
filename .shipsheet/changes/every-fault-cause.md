---
kind: fix
---

Every app fault report now holds one cause word from a fixed list, and a report with none is not sent.

The Mac reporter sets a cause for each kind (its own kind word: crash, engine crash, uncaught error, shown alert, setup step, slow main thread or failed update), which also covers reports from the pages. The telemetry audit flags a stored fault report with no cause.

The cause word is the kind's own word on the engine's cause list, so the two allowlists agree.
