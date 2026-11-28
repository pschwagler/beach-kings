#!/usr/bin/env bash
# Digest-pinned releases can have a repository digest but no tag. Docker's
# cleanup is restricted here to releases recoverable from this registry.
set -euo pipefail

used_images=$(docker ps -aq | xargs -r docker container inspect --format '{{.Image}}')
candidates=$(docker image ls --no-trunc --quiet --filter dangling=true | sort -u)
for id in $candidates; do
  if grep -Fxq "$id" <<< "$used_images"; then continue; fi
  refs=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$id")
  while IFS= read -r ref; do
    case "$ref" in
      ghcr.io/pschwagler/beach-kings/frontend@sha256:*|ghcr.io/pschwagler/beach-kings/backend@sha256:*)
        # Confirm this exact rollback image can still be pulled before removal.
        docker pull "$ref" >/dev/null
        docker image rm "$ref"
        ;;
    esac
  done <<< "$refs"
done
