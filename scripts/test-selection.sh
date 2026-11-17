#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/selection-tests
swiftc -swift-version 6 -module-cache-path .build/ModuleCache tests/SelectionTests.swift Sources/RearWindow/SelectionWebView.swift -o .build/selection-tests/runner
if [[ $# == 0 ]]; then
  set -- tests/*-selection.js
fi
.build/selection-tests/runner "$@"
