#!/usr/bin/env bash
# One-time developer setup. Safe to re-run. Usage: scripts/install/setup-dev.sh [--no-plugins]
set -uo pipefail
cd "$(dirname "$0")/../.."
failed=()
step() { # label, command...
  local label="$1"; shift
  printf '\n\033[1;36m==> %s\033[0m\n' "$label"
  if "$@"; then printf '\033[32m    ok: %s\033[0m\n' "$label"
  else printf '\033[31m    FAILED: %s\033[0m\n' "$label"; failed+=("$label"); fi
}

step "API dependencies" npm --prefix apps/api ci
step "Web dependencies" npm --prefix apps/web install
step "MCP dependencies" npm --prefix apps/mcp install
[ -d apps/ai/.venv ] || step "Python venv" python3 -m venv apps/ai/.venv
step "AI service dependencies" apps/ai/.venv/bin/pip install -e "apps/ai[dev]"

# Both services load .env from their own folder, so link them to the root file.
[ -f .env ] && for d in apps/api apps/ai; do [ -e "$d/.env" ] || ln -s ../../.env "$d/.env"; done

step "MCP server build" npm --prefix apps/mcp run build

if [ "${1:-}" != "--no-plugins" ]; then
  step "brag marketplace" claude plugin marketplace add latent-spaces/brag
  step "brag plugin" claude plugin install brag@brag --scope project
  step "example-skills (MCP builder, webapp testing)" claude plugin install example-skills@anthropic-agent-skills --scope project
  step "ui-ux-pro-max" claude plugin install ui-ux-pro-max@ui-ux-pro-max-skill --scope project
  step "taste-skill" claude plugin install taste-skill@taste-skill --scope project
  step "HyperFrames doctor" npx -y hyperframes doctor
  step "Kokoro TTS model download" npx -y hyperframes tts "Forge is ready." --voice af_heart --output "$(mktemp -d)/tts.wav"
fi

printf '\n'
if [ ${#failed[@]} -eq 0 ]; then echo "Setup complete."; else echo "Failed steps: ${failed[*]}"; exit 1; fi
