---
kind: fix
title: Retry a failed update download
sentence: A failed update download is now tried again, and when it still fails the notice says why.
---
download() returned only a bool, so every failure read "The download failed." The status and network error are kept, a busy server or dropped network is retried twice, and the failure text names the cause.
