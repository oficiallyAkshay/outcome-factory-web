---
kind: fix
title: Every app fault report names its cause
sentence: Every fault report from the Mac app and its pages now says why it broke.
---
The app's fault sender sets `cause` from the kind's row (`Faults.causes`), and the app's allowlist check now refuses an event that lacks a field marked required. The bundled list marks `app_fault.cause` required and adds the app's own cause words.
