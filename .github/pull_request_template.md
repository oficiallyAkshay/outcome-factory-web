<!-- What this changes, in plain words. -->

<!-- Keep one of the two lines below. feature: it gives an app user or a developer more power (a new screen, setting,
control or field). fix: a fix or internal work. The gate check fails a pull request that names none or both. -->
Kind: feature
Kind: fix

<!-- A feature also gives its note, held to the engine's rules by the gate check (scripts/note-gate.mjs):
Title: <2 to 6 words on what the user can now do>
Note: <one plain sentence on what the user can now do>
Picture: <a drawn .svg of it, committed under .github/notes/; no still or motion>
Steps: [{"target": "<the control>", "text": "<what the step says>", "until": "<the action that moves it on, optional>"}]
A feature only a developer feels gives one line "No note: <why>" in place of all of them. -->

<!-- A fix adds no control (no button, link or menu item). The gate check (scripts/new-controls.mjs) fails a fix that adds one.
Either mark the pull request "Kind: feature" with its note, or keep it a fix and add one line, with its reason after the colon:
No new control: <why>
A feature that adds a control and says "No note:" passes, and the check prints the control and the reason. -->
