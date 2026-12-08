#!/bin/sh
# LIGHTFRAME — Container start: deploy the release to the celld bucket, start the celld node,
# apply the D1 migrations once it runs, then keep the node in the foreground.
# Every start redeploys the image's release, so an update is a rebuild.
set -eu

for name in BETTER_AUTH_SECRET CELLD_BUCKET S3_ENDPOINT AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "LightFrame: $name is missing in vps/.env" >&2
    exit 1
  fi
done

project=$(mktemp -d)
# wrangler.json holds the secret: it lives only until the migrations are applied.
trap 'rm -rf "$project"' EXIT
node /opt/lightframe/vps/celld-project.mjs /opt/lightframe "$project"
database=$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).d1_databases[0].database_name" "$project/wrangler.json")
celld deploy "$project" --bucket "$CELLD_BUCKET"

# Single node: the peer listener stays on the loopback, only port 8080 is reachable (by Caddy).
celld --bucket "$CELLD_BUCKET" \
  --listen 0.0.0.0:8080 \
  --internal-listen 127.0.0.1:8081 \
  --advertise 127.0.0.1:8081 &
node_pid=$!
trap 'kill -TERM "$node_pid" 2>/dev/null; wait "$node_pid"; exit 143' TERM INT

# `celld d1` needs a running node: retry while it starts (about a minute at most).
attempt=0
until celld d1 migrations apply "$database" "$project" --bucket "$CELLD_BUCKET"; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 30 ] || ! kill -0 "$node_pid" 2>/dev/null; then
    echo "LightFrame: the D1 migrations could not be applied." >&2
    kill -TERM "$node_pid" 2>/dev/null || true
    exit 1
  fi
  sleep 2
done
rm -rf "$project"

wait "$node_pid"
