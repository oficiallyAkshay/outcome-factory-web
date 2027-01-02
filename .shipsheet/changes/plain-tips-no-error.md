---
kind: fix
title: Plain hover tips no longer raise errors
sentence: Hovering a button with a short word tip no longer throws an error in the background.
---
The tip reader parsed every data-tip as a table. It now builds a table only when the tip is a list of name and value pairs, and leaves plain words alone.
