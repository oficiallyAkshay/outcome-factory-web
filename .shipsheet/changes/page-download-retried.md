---
kind: fix
title: A front-end download with no answer is retried
sentence: A new page that did not download is now tried again at the next look, and the notice names the download as the cause.
---
A front-end archive download that got no answer is no longer remembered as a failed build, so the automatic check tries it again every 5 minutes. Its notice uses the same download text as the app download.
