#!/bin/sh
# LIGHTFRAME — Install or update LightFrame on your own server (Docker, celld, Caddy).
#
#   sh vps/install.sh
#
# First run: asks for the domain and the storage bucket, generates the secret, then starts
# LightFrame. Next runs (new release folder, same vps/.env): rebuild and restart, data kept.
set -eu
# vps/.env holds the secret and the bucket keys: every file written here is private.
umask 077

here=$(cd "$(dirname "$0")" && pwd)
env_file="$here/.env"

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  echo "Docker with the compose plugin is required: https://docs.docker.com/engine/install/" >&2
  exit 1
fi

# Value of a setting in vps/.env (empty if unset).
current() {
  sed -n "s/^$1=//p" "$env_file" | tail -n 1
}

# Writes NAME=value in vps/.env, replacing the previous line.
store() {
  tmp="$env_file.tmp"
  grep -v "^$1=" "$env_file" > "$tmp" || true
  printf '%s=%s\n' "$1" "$2" >> "$tmp"
  mv "$tmp" "$env_file"
  chmod 600 "$env_file"
}

ask() {
  if [ -n "$(current "$1")" ] && [ "$(current "$1")" != "s3://" ]; then return; fi
  if [ ! -t 0 ]; then
    echo "$1 is missing in $env_file (no terminal to ask for it)." >&2
    exit 1
  fi
  printf '%s: ' "$2"
  read -r answer
  if [ -z "$answer" ]; then
    echo "$1 is required." >&2
    exit 1
  fi
  store "$1" "$answer"
}

# Stops on a value that Caddy, compose or celld would read wrongly.
check() {
  value=$(current "$1")
  case "$value" in
    *'$'* | *' '* | *'"'* | *"'"*) echo "$1 must not contain spaces, quotes or \$ (in $env_file)." >&2; exit 1 ;;
  esac
  case "$1:$value" in
    LIGHTFRAME_DOMAIN:*/* | LIGHTFRAME_DOMAIN:*:*) echo "LIGHTFRAME_DOMAIN is a bare name, without https:// or path, e.g. www.example.com." >&2; exit 1 ;;
    CELLD_BUCKET:s3://?*) ;;
    CELLD_BUCKET:*) echo "CELLD_BUCKET starts with s3://, e.g. s3://my-site." >&2; exit 1 ;;
    S3_ENDPOINT:https://?*) ;;
    S3_ENDPOINT:*) echo "S3_ENDPOINT is an https:// address." >&2; exit 1 ;;
  esac
}

if [ ! -f "$env_file" ]; then
  cp "$here/.env.example" "$env_file"
  chmod 600 "$env_file"
fi

if [ -z "$(current BETTER_AUTH_SECRET)" ]; then
  store BETTER_AUTH_SECRET "$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"
fi

ask LIGHTFRAME_DOMAIN "Domain name (already pointing to this server), e.g. www.example.com"
ask CELLD_BUCKET "Storage bucket, e.g. s3://my-site"
ask S3_ENDPOINT "Bucket endpoint, e.g. https://ACCOUNT_ID.r2.cloudflarestorage.com"
ask AWS_ACCESS_KEY_ID "Bucket access key ID"
ask AWS_SECRET_ACCESS_KEY "Bucket secret access key"
for name in LIGHTFRAME_DOMAIN CELLD_BUCKET S3_ENDPOINT AWS_REGION AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; do
  check "$name"
done

docker compose -f "$here/compose.yaml" up -d --build

echo
echo "LightFrame starts on https://$(current LIGHTFRAME_DOMAIN)"
echo "Open https://$(current LIGHTFRAME_DOMAIN)/setup to create your admin account and your site."
echo "Logs: docker compose -f $here/compose.yaml logs -f lightframe"
