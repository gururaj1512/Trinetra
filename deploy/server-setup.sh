#!/usr/bin/env bash
# Turn a new Ubuntu 24.04 server into a public Trinetra demonstration with HTTPS.
# Give this file to the cloud provider as the initialization (cloud-init) script, or run it on the server with sudo.
# Steps for Oracle Cloud: docs/deployment.md
# Progress: sudo tail -f /var/log/cloud-init-output.log
set -euo pipefail

REPOSITORY=${REPOSITORY:-https://github.com/gururaj1512/Trinetra.git}
BRANCH=${BRANCH:-main}
FOLDER=${FOLDER:-/opt/trinetra}

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq docker.io docker-compose-v2 git curl python3

[ -d "$FOLDER/.git" ] || git clone --depth 1 --branch "$BRANCH" "$REPOSITORY" "$FOLDER"
cd "$FOLDER"

if [ ! -f .env ]; then
  # sslip.io gives every IP address a free name, which HTTPS needs. Set SITE_ADDRESS to use your own domain.
  if [ -z "${SITE_ADDRESS:-}" ]; then
    address=$(curl -4fsS --retry 5 https://checkip.amazonaws.com)
    SITE_ADDRESS="${address//./-}.sslip.io"
  fi
  python3 scripts/create_env.py TRINETRA_DEMO_MODE=true TRINETRA_SECURE_COOKIES=true "SITE_ADDRESS=$SITE_ADDRESS"
fi

docker compose --profile public up -d --build
echo "Trinetra will answer at https://$(sed -n 's/^SITE_ADDRESS=//p' .env) in a few minutes."
