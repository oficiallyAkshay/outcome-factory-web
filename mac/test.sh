#!/bin/sh
# Compile mac/core.swift with its checks and run them. Swift command line tools only.
# The checks read the telemetry allowlist the app bundles: the engine's (OF_ENGINE_DIR), else the copy in mac/.
set -eu
cd "$(dirname "$0")"
mkdir -p build
# Foundation's own wait for a program can miss its end and never return: Process.waitForEnd (core.swift) is the one wait.
if grep -n "\.waitUntilExit()" ./*.swift; then echo "FAIL: use waitForEnd() (core.swift), waitUntilExit() can hang" >&2; exit 1; fi
swiftc -o build/core-tests core.swift tests/main.swift
swiftc -o build/notice-tests notice.swift tests/notice/main.swift -framework Cocoa
build/notice-tests
ALLOW=telemetry-allowlist.json
if [ -n "${OF_ENGINE_DIR:-}" ] && [ -f "$OF_ENGINE_DIR/src/telemetry-allowlist.json" ]; then ALLOW="$OF_ENGINE_DIR/src/telemetry-allowlist.json"; fi
# With the engine at hand, its list and the app's own must agree on everything both hold: drift fails here, not in the field.
if [ -n "${OF_ENGINE_DIR:-}" ]; then
  [ "$ALLOW" != telemetry-allowlist.json ] || { echo "FAIL: OF_ENGINE_DIR is set but holds no src/telemetry-allowlist.json" >&2; exit 1; }
  node ../scripts/allowlist-agree.mjs "$ALLOW" telemetry-allowlist.json
fi
build/core-tests "$ALLOW"
