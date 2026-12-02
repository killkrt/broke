#!/bin/bash
# Builds the image for the home server (linux/amd64) and pushes it to the user's registry, as
# :<date>-<commit> and :latest. Run on the Mac, from main. Needs `docker login` once.
#
#   deploy/release.sh                what is committed on main
#   deploy/release.sh --any-branch   the current branch (to try something), without moving :latest
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
ANY=0
for arg in "$@"; do
  case $arg in
    --any-branch) ANY=1 ;;
    *) echo "Unknown option $arg" >&2; exit 2 ;;
  esac
done

# shellcheck disable=SC1091
[[ -f deploy/release.env ]] && source deploy/release.env
if [[ -z "${IMAGE:-}" ]]; then
  echo "Copy deploy/release.env.example to deploy/release.env and set IMAGE" >&2
  exit 2
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo "There are changes not committed: the version would not say what is inside" >&2
  exit 2
fi
if [[ $ANY == 0 && "$(git branch --show-current)" != main ]]; then
  echo "Not on main (--any-branch to release this branch anyway)" >&2
  exit 2
fi

VERSION=$(git log -1 --format=%cd-%h --date=format:%Y.%m.%d)
TAGS=("$IMAGE:$VERSION")
[[ $ANY == 0 ]] && TAGS+=("$IMAGE:latest")

echo "== Building $VERSION"
# Without attestations: one plain manifest, whose digest Unraid can compare.
docker buildx build --platform linux/amd64 --provenance=false --sbom=false --load \
  --build-arg "BROKE_VERSION=$VERSION" -f docker/Dockerfile -t "$IMAGE:$VERSION" .
for tag in "${TAGS[@]}"; do
  [[ "$tag" == "$IMAGE:$VERSION" ]] || docker tag "$IMAGE:$VERSION" "$tag"
  echo "== Pushing $tag"
  docker push "$tag"
done
echo "== Released $VERSION"
