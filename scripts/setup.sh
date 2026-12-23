#!/usr/bin/env sh
# One-time setup: ./scripts/setup.sh
# Safe to run again: it never overwrites your .env or Tirion settings.
set -eu

cd "$(dirname "$0")/.."

say() { printf '\n==> %s\n' "$1"; }
warn() { printf '  ! %s\n' "$1"; }

say "Checking Node.js (22.18+ needed by Omega)"
node -e '
const [a, b] = process.versions.node.split(".").map(Number);
if (a < 22 || (a === 22 && b < 18)) { console.error("  Node " + process.version + " is too old: install 22.18+"); process.exit(1); }
console.log("  " + process.version);'

say "Creating local config files (only if missing)"
if [ ! -f .env ]; then cp .env.example .env && echo "  made .env: fill in the SonarQube and GitHub values"; else echo "  .env exists, left as is"; fi
if [ ! -f config/tirion/user-settings.toml ]; then
  cp config/tirion/user-settings.example.toml config/tirion/user-settings.toml
  echo "  made config/tirion/user-settings.toml"
else
  echo "  config/tirion/user-settings.toml exists, left as is"
fi
mkdir -p runs state

# Reads one KEY=value from .env without sourcing it (values may hold symbols).
env_value() { sed -n "s/^$1=//p" .env | tail -n 1; }

# Pulls one Ollama model unless it is already there.
ensure_model() {
  if ollama list | awk 'NR>1 {print $1}' | grep -qx "$1"; then
    echo "  $1 is pulled ($2)"
  else
    echo "  pulling $1 ($2)"
    ollama pull "$1"
  fi
}

say "Checking Ollama"
OMEGA_MODEL_VALUE="$(env_value OMEGA_MODEL)"
OMEGA_MODEL_VALUE="${OMEGA_MODEL_VALUE:-ollama:gemma4:latest}"
# Tirion's local coding model: base_model under [model_profiles.local].
TIRION_LOCAL_MODEL="$(sed -n '/^\[model_profiles\.local\]/,/^\[/ s/^base_model *= *"\(.*\)"/\1/p' config/tirion/user-settings.toml | head -n 1)"
if command -v ollama >/dev/null 2>&1 && ollama list >/dev/null 2>&1; then
  case "$OMEGA_MODEL_VALUE" in
    ollama:*) ensure_model "${OMEGA_MODEL_VALUE#ollama:}" "Omega agents" ;;
    *) echo "  OMEGA_MODEL is hosted ($OMEGA_MODEL_VALUE); no local model needed" ;;
  esac
  if [ -n "$TIRION_LOCAL_MODEL" ]; then
    ensure_model "$TIRION_LOCAL_MODEL" "Tirion's local coding model"
  fi
else
  warn "Ollama is not running here. On a Mac, open the Ollama app."
  warn "On Linux you can run it in Docker: docker compose --profile ollama up -d"
  warn "and set CREW_OLLAMA_HOST=http://ollama:11434 in .env"
fi

say "Installing npm packages"
npm ci --ignore-scripts

say "Building the crew image (Node 22 + Omega + Tirion CLI + git + gh)"
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  docker compose build crew
else
  warn "Docker is not running: start Docker Desktop, then run: docker compose build crew"
fi

say "Health check on this machine"
npm run --silent doctor || true

cat <<'EOF'

Next steps
  1. Fill in .env (SonarQube and GitHub values for the fork).
  2. Install Tirion on this machine to build the code (see README, step 2).
  3. In Docker, Tirion uses OMEGA_MODEL when it is an openrouter: model, or Ollama.
     For another provider, run once:
       docker compose run --rm crew tirion auth login --setup
  4. Check the container end to end:
       docker compose run --rm crew node src/doctor/cli.ts --live
EOF
