# Outcome Factory app

![Clones](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/oficiallyAkshay/outcome-factory-web/clonometer/badges/clones.json)

The page and macOS app for Outcome Factory. You say what should be true, and an agent turns it into tickets and does the work.
The page shows your outcomes, the questions that wait for you, and the work as it runs.

The engine that does the work lives in its own repository. This repository holds only the front end (`web/`) and the app around it (`mac/`).

## Run the page

The page is static files with no build step. You need the engine running.

1. Start the engine (see its README). The engine serves this folder when its config sets `"web"` to the path of `web/`.
2. Open the engine's address in a browser. The default port is 7420.

To try the page with no engine, serve `web/` with any static server (for example `npx serve web`) and open it with `?demo`. A built-in demo engine runs and no network is used.

## Build the Mac app

You need macOS 13 or newer and the Xcode command line tools.

```
./mac/build.sh
```

The script builds the app and its Whisper helper (it fetches WhisperKit the first time) and signs the app ad hoc. `./mac/test.sh` runs the app's tests.

## More

- [Reference](docs/reference.md): every view, the engine routes the page reads, and how the app updates itself.
- [Contributing](CONTRIBUTING.md), [Security](SECURITY.md), [Code of conduct](CODE_OF_CONDUCT.md).
- [Third-party code](THIRD_PARTY.md): the libraries and fonts that ship with the page, with their licences.

Released under the [MIT licence](LICENSE).
