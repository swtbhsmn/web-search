#!/usr/bin/env bash
# Creates .env from .env.example and fills in missing secrets.
# Safe to run again: it only fills empty or placeholder values and never
# prints a secret. It never changes an existing POSTGRES_PASSWORD, because
# Postgres keeps the password it was first started with (in the volume).
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "created .env from .env.example"
fi

# set_if_empty NAME VALUE: sets NAME=VALUE when NAME is missing, empty or a placeholder.
set_if_empty() {
  local name=$1 value=$2 current
  current=$(grep -E "^${name}=" .env | head -1 | cut -d= -f2- || true)
  if [[ -z "$current" || "$current" == change-me* ]]; then
    if grep -qE "^${name}=" .env; then
      sed -i "s|^${name}=.*|${name}=${value}|" .env
    else
      printf '%s=%s\n' "$name" "$value" >> .env
    fi
    echo "generated ${name}"
  else
    echo "kept ${name} (already set)"
  fi
}

set_if_empty POSTGRES_PASSWORD "$(openssl rand -hex 24)"   # hex: it goes into a URL
set_if_empty SEARXNG_SECRET   "$(openssl rand -hex 32)"
chmod 600 .env   # secrets: readable by you only
echo ".env is ready. Start with: make up"
