#!/bin/sh
# Starts every crew container: gives Tirion its model and key from .env, picks the
# night to work on, then runs the command it was given.
set -eu

settings="$TIRION_HOME/config/user-settings.toml"
mkdir -p "$TIRION_HOME/config"

# First start only (no model chosen yet): Tirion uses the same OpenRouter model as
# the agents, or Ollama. Later changes, such as `tirion auth login --setup`, are kept.
[ -s "$settings" ] || echo 'schema_version = 1' > "$settings"
if ! grep -q '^\[roles\]' "$settings"; then
  case "${OMEGA_MODEL:-}" in
    openrouter:*)
      cat >> "$settings" <<TOML

[model_profiles.or]
provider_profile = "openrouter"
base_model = "${OMEGA_MODEL#openrouter:}"

[roles]
build = "or"

[permissions]
access = "workspace"
TOML
      ;;
    *) cat config/tirion/user-settings.example.toml >> "$settings" ;;
  esac
fi

# Stores the key and adds its provider profile to the settings. The key goes in
# through stdin, never on a command line.
if [ -n "${OPENROUTER_API_KEY:-}" ] && grep -q '^provider_profile = "openrouter"' "$settings"; then
  said="$(printf '%s' "$OPENROUTER_API_KEY" | tirion auth set openrouter 2>&1)" || { echo "$said" >&2; exit 1; }
fi

# Only the crew itself needs a night; one-off commands do not.
if [ "$*" = "node src/night-manager.ts" ]; then
  code=0
  RUN_ID="$(node scripts/container-start.ts)" || code=$?
  # 0, so Docker does not keep trying to start a second crew.
  [ "$code" -eq 3 ] && exit 0
  [ "$code" -eq 0 ] || exit "$code"
  export RUN_ID
fi

exec "$@"
