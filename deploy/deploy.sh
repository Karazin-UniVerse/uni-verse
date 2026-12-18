#!/usr/bin/env bash
# Deploys one commit on the VPS. CI runs it through a forced-command SSH key:
#   argument (or SSH_ORIGINAL_COMMAND): the 40-character commit SHA
#   stdin: KEY=value lines; only the keys listed below are accepted
# Install once: scp deploy/deploy.sh to /opt/universe/ and chmod 700 (see docs/deployment.md).
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/universe}"
REPOSITORY_RAW_URL="${REPOSITORY_RAW_URL:-https://raw.githubusercontent.com/Karazin-UniVerse/uni-verse}"
CI_ENV_KEYS=(FRONTEND_URL NEXT_PUBLIC_API_URL GOOGLE_CLIENT_ID CORS_ALLOWED_ORIGINS)
INPUT_KEYS=(GHCR_USER GHCR_TOKEN "${CI_ENV_KEYS[@]}")

sha="${1:-${SSH_ORIGINAL_COMMAND:-}}"

if [[ ! "$sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "deploy: expected a 40-character commit SHA, got '$sha'" >&2
  exit 2
fi

cd "$DEPLOY_DIR"

declare -A input=()

while IFS='=' read -r key value; do
  if [[ -z "$key" ]]; then
    continue
  fi

  if [[ " ${INPUT_KEYS[*]} " != *" $key "* ]]; then
    echo "deploy: unexpected input key '$key'" >&2
    exit 2
  fi

  input[$key]="$value"
done

release="$(mktemp -d)"
trap 'rm -rf "$release"' EXIT

for file in docker-compose.yml Caddyfile; do
  curl --fail --silent --show-error --location --max-time 30 \
    --output "$release/$file" "$REPOSITORY_RAW_URL/$sha/deploy/$file"
done

for key in "${CI_ENV_KEYS[@]}"; do
  printf '%s=%s\n' "$key" "${input[$key]:-}"
done >"$release/ci.env"

previous_tag="$(cat .image-tag 2>/dev/null || true)"

for file in docker-compose.yml Caddyfile ci.env; do
  if [[ -f "$file" ]]; then
    cp "$file" "$file.previous"
  fi

  cp "$release/$file" "$file"
done

pull_status=0
{
  printf '%s' "${input[GHCR_TOKEN]:-}" | docker login ghcr.io --username "${input[GHCR_USER]:-}" --password-stdin &&
    IMAGE_TAG="$sha" docker compose pull --quiet
} || pull_status=$?
docker logout ghcr.io >/dev/null 2>&1 || true

if ((pull_status == 0)) && IMAGE_TAG="$sha" docker compose up --detach --wait --wait-timeout 180 --remove-orphans; then
  printf '%s\n' "$sha" >.image-tag
  # Each release is a new tag, so old images are not dangling: --all is needed. 72h keeps recent ones for a fast rollback.
  docker image prune --all --force --filter "until=72h" >/dev/null || echo "deploy: image prune failed; the release is live" >&2
  echo "deploy: $sha is live"
  exit 0
fi

echo "deploy: $sha failed, rolling back to '${previous_tag:-none}'" >&2

for file in docker-compose.yml Caddyfile ci.env; do
  if [[ -f "$file.previous" ]]; then
    cp "$file.previous" "$file"
  fi
done

if [[ -n "$previous_tag" ]]; then
  IMAGE_TAG="$previous_tag" docker compose up --detach --wait --wait-timeout 180 --remove-orphans ||
    echo "deploy: rollback to $previous_tag failed; manual recovery required" >&2
fi

exit 1
