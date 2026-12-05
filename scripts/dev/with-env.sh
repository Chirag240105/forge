#!/usr/bin/env bash
# Runs a command with the AWS_* names the code reads, filled from older S3_* names in .env.
# .env is never changed and no value is printed. Usage: scripts/dev/with-env.sh <command...>
set -euo pipefail
env_file="$(cd "$(dirname "$0")/../.." && pwd)/.env"

read_env() {
  sed -n "s/^$1=//p" "$env_file" | tail -n1 | tr -d '\r' | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

for pair in AWS_REGION:S3_REGION AWS_S3_BUCKET:S3_BUCKET \
  AWS_ACCESS_KEY_ID:S3_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY:S3_SECRET_ACCESS_KEY; do
  name=${pair%:*} old=${pair#*:}
  # A value already in the shell or in .env under the new name wins.
  if [ -z "${!name:-}" ] && [ -z "$(read_env "$name")" ] && [ -n "$(read_env "$old")" ]; then
    export "$name=$(read_env "$old")"
  fi
done

exec "$@"
