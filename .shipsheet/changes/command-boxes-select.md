---
kind: fix
title: Command boxes can be selected
sentence: In the Mac app you can now click a command in a question to select the whole of it.
---
The command box set only the unprefixed `user-select`, which the Mac app's web view ignores, so it kept the canvas rule that forbids selection. A press on a command also started a canvas pan.
