---
kind: fix
---

The Mac disk image and the page archive carry no picture metadata, machine leftovers or home-folder paths.

scripts/release-clean.mjs strips JPEG, PNG and WebP metadata, drops logs, source maps, env files and .DS_Store, and turns home paths into "~". mac/build.sh runs it over the app's Resources before signing; scripts/page-pack.mjs runs it on its staged copy. With OF_PRIVATE_WORDS_FILE set (read in memory only), a left private word stops the build and only the rule counts are printed.
