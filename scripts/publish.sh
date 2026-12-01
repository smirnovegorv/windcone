#!/usr/bin/env bash
# Build and push the images from this machine, for when CI is not an option.
# Requires a GitHub token with write:packages:
#
#   echo "$TOKEN" | docker login ghcr.io -u <user> --password-stdin
#   ./scripts/publish.sh [tag]
#
# The tag defaults to `git describe --tags --always --dirty`. `latest` is moved
# with every publish; pass a tag such as v0.1.0 to keep releases addressable.
set -euo pipefail
cd "$(dirname "$0")/.."

registry="${WINDCONE_REGISTRY:-ghcr.io/smirnovegorv}"
tag="${1:-$(git describe --tags --always --dirty 2>/dev/null || date -u +%Y%m%dT%H%MZ)}"
tag="${tag//\//-}"

echo "→ base"
docker build -f Dockerfile.base -t windcone-base:local .

echo "→ engine ($tag)"
docker build -f Dockerfile.engine \
  --build-arg BASE=windcone-base:local \
  --build-arg EXTRAS=aurora,data \
  -t "$registry/windcone-engine:$tag" \
  -t "$registry/windcone-engine:latest" .

echo "→ web ($tag)"
docker build -f Dockerfile.web \
  -t "$registry/windcone-web:$tag" \
  -t "$registry/windcone-web:latest" .

docker tag windcone-base:local "$registry/windcone-base:$tag"
docker tag windcone-base:local "$registry/windcone-base:latest"

echo "→ push ($registry)"
for name in base engine web; do
  docker push "$registry/windcone-$name:$tag"
  docker push "$registry/windcone-$name:latest"
done

echo
echo "готово: $registry/windcone-engine:$tag"
