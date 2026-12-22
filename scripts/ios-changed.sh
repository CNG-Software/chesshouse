#!/usr/bin/env bash
# CI's changes job (.github/workflows/ci.yml): prints "true" if the iOS app's inputs changed
# between <base> and <head>, so the macOS job only runs when it has something to test. When in
# doubt it prints "true": a skipped iOS job must never hide a real change.
#
#   scripts/ios-changed.sh <base> <head>
#
# <base> is the PR's base or the push's `before`. An empty or all-zero base (a new branch)
# falls back to where the branch left origin/dev.
set -uo pipefail

base="${1:-}"
head="${2:?head commit}"

# Everything the app is built or tested from: its own code, the lessons and parity vectors,
# the theme and pieces exported from the website, the scripts that export them, and the
# toolchain (dependencies and this workflow).
inputs='^(apps/ios/|packages/|fixtures/|apps/web/app/globals\.css$|apps/web/lib/theme-config\.ts$|apps/web/lib/progress\.ts$|apps/web/public/pieces/|scripts/export-ios\.ts$|scripts/lib/|scripts/gen-progress-vectors\.ts$|package\.json$|pnpm-lock\.yaml$|\.github/workflows/ci\.yml$)'

if [ -z "$base" ] || [[ "$base" =~ ^0+$ ]]; then
    base="$(git merge-base origin/dev "$head" 2>/dev/null || true)"
fi
if [ -z "$base" ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
    echo true
    exit 0
fi
if ! files="$(git diff --name-only "$base" "$head" 2>/dev/null)"; then
    echo true
    exit 0
fi
if grep -qE "$inputs" <<<"$files"; then echo true; else echo false; fi
