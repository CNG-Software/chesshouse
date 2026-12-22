#!/usr/bin/env bash
# CI's promote job (.github/workflows/ci.yml), after a push has passed CI: merge the pushed
# commit into dev and push dev, then fast-forward main to dev and push main. A push to dev
# goes straight on to main. main only ever moves here, so it is always a fast-forward.
#
#   scripts/promote.sh <pushed-branch> <pushed-sha>
#
# PROMOTE_CHECK is the command run on a merge commit, which CI never tested (dev had moved on
# since the branch was cut). The default is the Linux gates; the local rehearsal overrides it.
set -euo pipefail

branch="${1:?pushed branch}"
sha="${2:?pushed commit}"
check="${PROMOTE_CHECK:-pnpm install --frozen-lockfile && pnpm format:check && pnpm typecheck && pnpm check && pnpm build && pnpm --filter @chesshouse/ios generate && swift test --package-path apps/ios}"
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"

fail() {
    echo "::error::$1"
    echo "**Not promoted:** $1" >>"$summary"
    exit 1
}

if [ "$branch" = "main" ]; then
    echo "A push to main: nothing to promote."
    exit 0
fi

git fetch --quiet origin dev main

if [ "$branch" != "dev" ] && git merge-base --is-ancestor "$sha" origin/dev; then
    echo "dev already has $branch at ${sha:0:7}."
    echo "- **dev** already has $branch at \`${sha:0:7}\`" >>"$summary"
    git checkout --quiet -B dev origin/dev
elif [ "$branch" != "dev" ]; then
    git checkout --quiet -B dev origin/dev
    if ! git merge --quiet --no-edit "$sha"; then
        git merge --abort || true
        fail "$branch conflicts with dev: merge dev into $branch and push again."
    fi
    if [ "$(git rev-parse HEAD)" = "$sha" ]; then
        how="fast-forward"
    else
        how="merge commit (checked before pushing)"
        echo "dev had moved on: checking the merged tree before pushing it."
        bash -c "$check" || fail "the merge of $branch into dev doesn't pass the checks."
    fi
    git push --quiet origin dev
    echo "- **dev** ← $branch at \`${sha:0:7}\` ($how): \`$(git rev-parse --short HEAD)\`" >>"$summary"
fi

# The commit that goes to main is the one just checked: the pushed dev commit, or the dev commit
# made above, never a newer dev that CI hasn't passed yet.
if [ "$branch" = "dev" ]; then target="$sha"; else target="$(git rev-parse dev)"; fi
git checkout --quiet -B main origin/main
git merge --quiet --ff-only "$target" ||
    fail "main has commits dev doesn't: merge main into dev and push dev."
git push --quiet origin main
echo "- **main** fast-forwarded to dev: \`$(git rev-parse --short HEAD)\`" >>"$summary"
