---
kind: fix
title: Name anonymous page error frames
sentence: A page error in the Mac app now always reports a function name or a line, even from an anonymous frame.
---
The page script took the function from the text before `@` in a stack frame, so an anonymous or arrow frame gave none. It now keeps the plain name before any `/<` suffix and falls back to `anonymous`, so every uncaught report carries a function and a line.
