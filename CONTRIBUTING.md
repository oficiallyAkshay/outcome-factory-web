# Contributing

Thank you for helping. Small, focused pull requests are easiest to review.

- **Report a problem or an idea**: open an issue with the template. Say what you did, what you saw and what you expected.
- **Change the page** (`web/`): it is plain JavaScript and CSS with no build step. Keep decisions pure in `web/model/` and markup in `web/views/`.
- **Change the Mac app** (`mac/`): build with `./mac/build.sh` and run `./mac/test.sh`.
- **Run the tests**: `node --test tests/<file>.test.mjs` for the file that covers your change. CI runs the whole suite.
- **Pull request**: describe the change in a few lines and what you tested. Show a screenshot for a visible change.
- **Licence**: by contributing you agree that your work is released under the [MIT licence](LICENSE).

Be kind: see the [code of conduct](CODE_OF_CONDUCT.md).
