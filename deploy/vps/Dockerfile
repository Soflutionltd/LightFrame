# LIGHTFRAME — Server image: the release files, Node.js (to prepare the celld project) and celld.
# Built from the release folder: docker compose -f vps/compose.yaml up -d --build
FROM node:24-slim

ARG TARGETARCH
# celld release and the SHA-256 of its Linux binaries (https://github.com/denoland/celld/releases).
ARG CELLD_VERSION=0.6.3
ARG CELLD_SHA256_AMD64=5084a083472cf036551a7eac63fa24d22bb9a56323c517f63205724c12783047
ARG CELLD_SHA256_ARM64=6d617cdf9f049e43ca6a4e37c4cce5d8e35395c8e86b371c984d32ba7d803bf5

RUN set -eu; \
  apt-get update; \
  apt-get install -y --no-install-recommends ca-certificates curl; \
  rm -rf /var/lib/apt/lists/*; \
  case "$TARGETARCH" in \
    amd64) arch=x86_64; sum="$CELLD_SHA256_AMD64" ;; \
    arm64) arch=aarch64; sum="$CELLD_SHA256_ARM64" ;; \
    *) echo "celld has no binary for $TARGETARCH" >&2; exit 1 ;; \
  esac; \
  curl -fsSL -o /tmp/celld.gz "https://github.com/denoland/celld/releases/download/v${CELLD_VERSION}/celld-${arch}-unknown-linux-gnu.gz"; \
  echo "$sum  /tmp/celld.gz" | sha256sum -c -; \
  gunzip -c /tmp/celld.gz > /usr/local/bin/celld; \
  chmod 755 /usr/local/bin/celld; \
  rm /tmp/celld.gz

COPY --chown=node:node . /opt/lightframe
USER node
WORKDIR /home/node
EXPOSE 8080
ENTRYPOINT ["/bin/sh", "/opt/lightframe/vps/entrypoint.sh"]
