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

say "Checking Ollama"
OMEGA_MODEL_VALUE="$(env_value OMEGA_MODEL)"
OMEGA_MODEL_VALUE="${OMEGA_MODEL_VALUE:-ollama:gemma4:latest}"
case "$OMEGA_MODEL_VALUE" in
  ollama:*)
    MODEL="${OMEGA_MODEL_VALUE#ollama:}"
    if command -v ollama >/dev/null 2>&1 && ollama list >/dev/null 2>&1; then
      if ollama list | awk 'NR>1 {print $1}' | grep -qx "$MODEL"; then
        echo "  $MODEL is pulled"
      else
        echo "  pulling $MODEL"
        ollama pull "$MODEL"
      fi
    else
      warn "Ollama is not running here. On a Mac, open the Ollama app."
      warn "On Linux you can run it in Docker: docker compose --profile ollama up -d"
      warn "and set CREW_OLLAMA_HOST=http://ollama:11434 in .env"
    fi
    ;;
  *) echo "  OMEGA_MODEL is hosted ($OMEGA_MODEL_VALUE); no local model needed" ;;
esac

say "Installing npm packages"
npm ci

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
  3. Set Tirion's model once inside the container:
       docker compose run --rm crew tirion auth login --setup
  4. Check the container end to end:
       docker compose run --rm crew node src/doctor/cli.ts --live
EOF
