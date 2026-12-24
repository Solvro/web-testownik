#!/usr/bin/env bash
# Packs @solvro/feedback from a checkout of the widget's repository and installs it.
# Usage: apps/web/vendor/update.sh <path to the widget's repository>
set -euo pipefail

vendor=$(cd "$(dirname "$0")" && pwd)
package=$(cd "${1:?path to the widget repository}/packages/feedback" && pwd)

if [ -n "$(git -C "$package" status --porcelain)" ]; then
  echo "The widget has uncommitted changes, so its commit would not say what is inside." >&2
  exit 1
fi

commit=$(git -C "$package" rev-parse --short=7 HEAD)
version=$(node -p "require('$package/package.json').version")
# pnpm reuses its copy of a file with a known name, so every pack needs its own.
file="solvro-feedback-$version-$commit.tgz"
packed=$(mktemp -d)
trap 'rm -r "$packed"' EXIT

(cd "$package" && pnpm install --frozen-lockfile && pnpm build && pnpm pack --pack-destination "$packed")

rm -f "$vendor"/solvro-feedback-*.tgz
mv "$packed"/*.tgz "$vendor/$file"
cd "$vendor" && shasum -a 256 "$file" >SHA256SUMS
cd .. && npm pkg set "dependencies.@solvro/feedback=file:vendor/$file" && pnpm install --no-frozen-lockfile
echo "Installed $file"
