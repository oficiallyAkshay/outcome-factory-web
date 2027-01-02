---
kind: fix
title: Name the cause of page faults
sentence: A page error from an unnamed function now reports the function it came from, and a board read with a bad row list no longer fails.
---
The page script names an anonymous frame from its source line, and placeRows skips a missing or malformed row list.
